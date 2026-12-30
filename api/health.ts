interface ApiRequest {
  method?: string;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  json: (payload: unknown) => void;
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({error: 'Method not allowed'});
    return;
  }

  res.status(200).json({
    ok: true,
    hasKey: Boolean(process.env.GEMINI_API_KEY?.trim()),
    environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown',
    model: 'gemini-3.5-flash-lite',
  });
}
