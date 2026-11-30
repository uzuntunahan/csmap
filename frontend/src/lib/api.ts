import type {
  CoachingReportResponse,
  DemoListItem,
  MatchMeta,
  RoundPayload,
} from '../types/replay';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      if (body?.detail) detail = String(body.detail);
    } catch {
      // ignore non-json error body
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export async function fetchDemos(): Promise<DemoListItem[]> {
  const data = await requestJson<{ demos: DemoListItem[] }>('/api/demos');
  return data.demos;
}

export async function fetchDemoMeta(demoId: string): Promise<MatchMeta> {
  return requestJson<MatchMeta>(`/api/demos/${encodeURIComponent(demoId)}/meta`);
}

export async function parseDemo(demoId: string, force = true): Promise<MatchMeta> {
  const data = await requestJson<{ meta: MatchMeta }>(
    `/api/demos/${encodeURIComponent(demoId)}/parse?force=${force ? 'true' : 'false'}`,
    { method: 'POST' },
  );
  return data.meta;
}

export async function uploadDemo(file: File): Promise<MatchMeta> {
  const form = new FormData();
  form.append('file', file);
  const data = await requestJson<{ meta: MatchMeta }>('/api/demos/upload', {
    method: 'POST',
    body: form,
  });
  return data.meta;
}

export async function fetchRoundPayload(demoId: string, roundNum: number): Promise<RoundPayload> {
  return requestJson<RoundPayload>(
    `/api/demos/${encodeURIComponent(demoId)}/rounds/${roundNum}`,
  );
}

export async function generateCoachingReport(params: {
  demo_id: string;
  round_num?: number | null;
  language: 'tr' | 'en';
  provider: 'api' | 'local';
}): Promise<CoachingReportResponse> {
  return requestJson<CoachingReportResponse>('/api/analysis/report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}
