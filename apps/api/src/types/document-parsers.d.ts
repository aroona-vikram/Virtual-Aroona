declare module 'mammoth' {
  export function extractRawText(options: { buffer: Buffer }): Promise<{ value: string }>;
}

declare module 'pdf-parse' {
  const pdfParse: (buf: Buffer) => Promise<{ text: string }>;
  export default pdfParse;
}

declare module 'xlsx' {
  export function read(data: Buffer | ArrayBuffer | string, options?: { type?: string }): {
    SheetNames: string[];
    Sheets: Record<string, unknown>;
  };

  export const utils: {
    sheet_to_json<T>(sheet: unknown, options?: { defval?: unknown }): T[];
  };
}
