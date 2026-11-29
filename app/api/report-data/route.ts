export function POST() {
  // The legacy attempts relation is absent. Keep this endpoint closed until
  // an authorized consumer and its record mapping have been verified.
  return Response.json(
    { error: "This report data endpoint is unavailable." },
    { status: 410, headers: { "Cache-Control": "no-store" } },
  );
}
