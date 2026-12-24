// Package activities holds the activities of the Checkout saga, per ADR-0302.
package activities

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"

	"github.com/tabmadi/sovereign-platform-template/libs/go/apiversion"
	"github.com/tabmadi/sovereign-platform-template/libs/go/authz"
	"github.com/tabmadi/sovereign-platform-template/libs/go/id"
	"github.com/tabmadi/sovereign-platform-template/libs/go/money"
	"github.com/tabmadi/sovereign-platform-template/services/orders/internal/store"
	"github.com/tabmadi/sovereign-platform-template/services/orders/internal/workflows"
)

// defaultCurrency is the currency of an order before catalog answers. The product's
// own currency replaces it as soon as the total is known.
const defaultCurrency = "EUR"

type Activities struct {
	DB         *pgxpool.Pool
	Granter    authz.Granter
	HTTP       *http.Client
	CatalogURL string
	PaymentURL string
}

func New(db *pgxpool.Pool, granter authz.Granter) *Activities {
	return &Activities{
		DB:      db,
		Granter: granter,
		// otelhttp injects the W3C traceparent on every outbound call, so the catalog and payment server spans join under
		// this activity's span. Without it, the hop starts a separate root trace.
		HTTP:       &http.Client{Transport: otelhttp.NewTransport(http.DefaultTransport)},
		CatalogURL: env("CATALOG_URL", "http://catalog-server.platform.svc.cluster.local"),
		PaymentURL: env("PAYMENT_URL", "http://payment-server.platform.svc.cluster.local"),
	}
}

func env(k, def string) string {
	v := os.Getenv(k)
	if v != "" {
		return v
	}
	return def
}

// CreateOrderActivity is dual-write leg 1, per ADR-0304. The handler mints the identifier.
// So `on conflict (id) do nothing` makes a retry run again and not duplicate. An empty result means the second attempt.
func (a *Activities) CreateOrderActivity(ctx context.Context, in workflows.CheckoutInput) error {
	orderID, err := id.Parse("order", in.OrderID)
	if err != nil {
		return fmt.Errorf("create order: parse order id: %w", err)
	}
	productID, err := id.Parse("product", in.ProductID)
	if err != nil {
		return fmt.Errorf("create order: parse product id: %w", err)
	}
	orgID, err := id.Parse("org", in.OrgID)
	if err != nil {
		return fmt.Errorf("create order: parse org id: %w", err)
	}

	_, err = store.New(a.DB).CreateOrder(
		ctx,
		store.CreateOrderParams{
			ID:        pgtype.UUID{Bytes: orderID.UUID(), Valid: true},
			ProductID: pgtype.UUID{Bytes: productID.UUID(), Valid: true},
			Quantity:  in.Quantity,
			// The total starts at zero, and the saga sets it after catalog answers. So an order can only have the currency of
			// its product.
			Currency:       defaultCurrency,
			OwnerID:        in.OwnerID,
			OrgID:          pgtype.UUID{Bytes: orgID.UUID(), Valid: true},
			IdempotencyKey: in.IdempotencyKey,
		},
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return fmt.Errorf("create order: insert: %w", err)
	}
	return nil
}

// GrantOrderAccessActivity is dual-write leg 2, per ADR-0304. It writes two tuples, because `order#read` is `owner or
// write from org`. Grant treats an existing tuple as success, so a retry of either write is safe.
func (a *Activities) GrantOrderAccessActivity(ctx context.Context, orderID, ownerID, orgID string) error {
	err := a.Granter.Grant(ctx, "user:"+ownerID, "owner", "order:"+orderID)
	if err != nil {
		return fmt.Errorf("grant order owner: %w", err)
	}
	err = a.Granter.Grant(ctx, "org:"+orgID, "org", "order:"+orderID)
	if err != nil {
		return fmt.Errorf("grant order org: %w", err)
	}
	return nil
}

// LookupProductActivity returns the price as the shared money type, per ADR-0300. An activity result is a boundary
// like any other, and with a bare number the caller must remember the scale.
func (a *Activities) LookupProductActivity(ctx context.Context, productID string) (money.Amount, error) {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, a.CatalogURL+"/products/"+productID, nil)
	req.Header.Set(apiversion.Header, apiversion.Current)
	resp, err := a.HTTP.Do(req)
	if err != nil {
		return money.Amount{}, fmt.Errorf("lookup product: call catalog: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return money.Amount{}, fmt.Errorf("catalog status %d", resp.StatusCode)
	}
	var out struct {
		Price struct {
			Amount   string `json:"amount"`
			Currency string `json:"currency"`
		} `json:"price"`
	}
	err = json.NewDecoder(resp.Body).Decode(&out)
	if err != nil {
		return money.Amount{}, fmt.Errorf("lookup product: decode response: %w", err)
	}
	price, err := money.Parse(out.Price.Amount, out.Price.Currency)
	if err != nil {
		return money.Amount{}, fmt.Errorf("lookup product: %w", err)
	}
	return price, nil
}

func (a *Activities) SetOrderTotalActivity(ctx context.Context, orderID string, total money.Amount) error {
	parsed, err := id.Parse("order", orderID)
	if err != nil {
		return fmt.Errorf("set order total: parse order id: %w", err)
	}
	var amount pgtype.Numeric
	err = amount.Scan(total.String())
	if err != nil {
		return fmt.Errorf("set order total: %w", err)
	}
	err = store.New(a.DB).SetOrderTotal(
		ctx,
		store.SetOrderTotalParams{
			ID:       pgtype.UUID{Bytes: parsed.UUID(), Valid: true},
			Total:    amount,
			Currency: total.Currency(),
		},
	)
	if err != nil {
		return fmt.Errorf("set order total: update: %w", err)
	}
	return nil
}

// ChargeActivity calls payment with an idempotency key derived from the order ID.
// It returns the charge handle ID. The order id already has a type prefix, per ADR-0003,
// so it names its own type in payment's dedup store without a second prefix.
func (a *Activities) ChargeActivity(ctx context.Context, orderID string, total money.Amount) (string, error) {
	body, err := json.Marshal(
		map[string]any{
			"order_id": orderID,
			"amount":   map[string]string{"amount": total.String(), "currency": total.Currency()},
		},
	)
	if err != nil {
		return "", fmt.Errorf("charge: marshal request: %w", err)
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, a.PaymentURL+"/charges", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", orderID)
	req.Header.Set(apiversion.Header, apiversion.Current)
	resp, err := a.HTTP.Do(req)
	if err != nil {
		return "", fmt.Errorf("charge: call payment: %w", err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusAccepted {
		return "", fmt.Errorf("payment status %d", resp.StatusCode)
	}
	var out struct {
		ID string `json:"id"`
	}
	err = json.NewDecoder(resp.Body).Decode(&out)
	if err != nil {
		return "", fmt.Errorf("charge: decode response: %w", err)
	}
	return out.ID, nil
}

// MarkOrderStatusActivity writes the terminal status of an order. The workflow
// carries the wire form, and the column holds the bare uuid, per ADR-0003. This is
// where the two meet.
func (a *Activities) MarkOrderStatusActivity(ctx context.Context, orderID, status string) error {
	parsed, err := id.Parse("order", orderID)
	if err != nil {
		return fmt.Errorf("mark order status: parse order id: %w", err)
	}
	_, err = a.DB.Exec(ctx, `update orders set status = $2 where id = $1`, parsed.UUID(), status)
	if err != nil {
		return fmt.Errorf("mark order status: update: %w", err)
	}
	return nil
}
