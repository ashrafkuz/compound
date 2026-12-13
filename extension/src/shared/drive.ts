// Drive file metadata as the server's GET /drive/files returns it. Never file contents.
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string;
  size?: string;
  parents?: string[];
}
