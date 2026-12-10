import { text } from "@/lib/text";

export default function SignedOut() {
  return (
    <main className="narrow">
      <h1>{text.signedOut}</h1>
      <p>
        <a className="button" href="/auth/sign-in">
          {text.signIn}
        </a>
      </p>
    </main>
  );
}
