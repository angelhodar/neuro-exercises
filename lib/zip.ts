import AdmZip from "adm-zip";

export interface ZipFileItem {
  content: Buffer;
  path: string;
}

export function createZipBuffer(files: ZipFileItem[]): Buffer {
  const zip = new AdmZip();

  for (const file of files) {
    if (file.path) {
      zip.addFile(file.path, file.content);
    }
  }

  return zip.toBuffer();
}

export function extractFiles(zipBuffer: Buffer): ZipFileItem[] {
  const zip = new AdmZip(zipBuffer);
  const entries = zip.getEntries();
  const extractedFiles: ZipFileItem[] = [];

  for (const entry of entries) {
    // Skip directories
    if (!entry.isDirectory) {
      extractedFiles.push({
        content: entry.getData(),
        path: entry.entryName,
      });
    }
  }

  return extractedFiles;
}
