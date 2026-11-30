import * as FileSystem from 'expo-file-system/legacy';

/**
 * Streams the photo bytes natively (no base64 in JS memory) as the raw request body.
 * Server contract: PUT /photos/:id/file -> { url }.
 */
export async function uploadFileBinary(url: string, localUri: string, headers: Record<string, string>): Promise<string> {
  const res = await FileSystem.uploadAsync(url, localUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': 'image/jpeg', ...headers },
  });
  if (res.status >= 400) throw { response: { status: res.status, data: safeJson(res.body) } };
  const body = safeJson(res.body);
  if (!body?.url) throw new Error('Upload response missing url');
  return body.url;
}

function safeJson(s: string): any {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}
