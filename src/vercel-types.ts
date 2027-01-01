export type VercelRequest = {
  method?: string;
  headers: Record<string, string | undefined>;
  body?: any;
};

export type VercelResponse = {
  statusCode: number;
  status(code: number): VercelResponse;
  json(value: unknown): VercelResponse;
  setHeader(name: string, value: string): void;
};
