/** docker compose healthcheck 용 */
export function GET() {
  return Response.json({ status: 'ok' });
}
