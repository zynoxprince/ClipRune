"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="error-page">
      <h1>Something interrupted the studio.</h1>
      <p>Your saved projects are still on this device.</p>
      <button className="button primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
