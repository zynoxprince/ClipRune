import Link from "next/link";
export default function NotFound() {
  return (
    <main className="error-page">
      <h1>This page is outside the frame.</h1>
      <Link className="button primary" href="/">
        Back to the studio
      </Link>
    </main>
  );
}
