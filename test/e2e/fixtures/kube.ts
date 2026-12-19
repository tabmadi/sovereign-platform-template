// Minimal kubectl port-forward helper for the bootstrap. The bootstrap reaches admin APIs that no edge route exposes.
import { type ChildProcess, spawn } from "node:child_process";
import net from "node:net";

export type PortForward = { stop: () => void };

 async function probe(port: number): Promise<boolean> {
  return await new Promise((resolve) => {
    const sock = net.connect({ host: "127.0.0.1", port }, () => {
      sock.destroy();
      resolve(true);
    });
    sock.on("error", () =>{  resolve(false); });
    sock.setTimeout(1000, () => {
      sock.destroy();
      resolve(false);
    });
  });
}

async function waitForPort(port: number, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await probe(port)) {
      return;
    }
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 300);
    });
  }
  throw new Error(`port-forward to 127.0.0.1:${port} did not come up within ${timeoutMs}ms`);
}

// portForward starts `kubectl -n <ns> port-forward svc/<svc> <local>:<remote>` and resolves when the local port accepts connections.
// Call stop() to end it.
export async function portForward(
  svc: string,
  local: number,
  remote: number,
  ns = "platform",
): Promise<PortForward> {
  const proc: ChildProcess = spawn(
    "kubectl",
    ["-n", ns, "port-forward", `svc/${svc}`, `${local}:${remote}`],
    { stdio: "ignore" },
  );
  proc.on("error", (err) => {
    throw new Error(`failed to spawn kubectl port-forward for ${svc}: ${err.message}`);
  });
  await waitForPort(local);
  return {
    stop: () => {
      proc.kill();
    },
  };
}
