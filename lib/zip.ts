import AdmZip from "adm-zip";

export interface ZipFileItem {
  content: string;
  path: string;
}

export function createZipBuffer(files: ZipFileItem[]): Buffer {
  const zip = new AdmZip();

  for (const file of files) {
    if (file.path && file.content) {
      zip.addFile(file.path, Buffer.from(file.content, "utf-8"));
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
      const content = zip.readAsText(entry, "utf-8");
      extractedFiles.push({
        content,
        path: entry.entryName,
      });
    }
  }

  return extractedFiles;
}
