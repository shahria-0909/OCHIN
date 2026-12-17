export async function handler() {
  return {
    statusCode: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify({
      service: 'ochin-edge-health',
      status: 'ok',
      timestamp: Date.now(),
    }),
  };
}
