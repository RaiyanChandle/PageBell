export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-6 py-12">
      <div className="rounded-lg border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
          PageBell
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
          Owner Console
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-slate-600">
          Self-hosted customer support console. Authentication and inbox views
          are being built in the Day 1–Day 3 milestones.
        </p>
      </div>
    </main>
  );
}
