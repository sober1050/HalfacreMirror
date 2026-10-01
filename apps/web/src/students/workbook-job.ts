import type { StudentInput } from '@halfacre/contracts';
import type { ImportPreview } from './import-preview';

export type WorkbookJob =
  { kind: 'read'; data: ArrayBuffer } | { kind: 'write'; students: StudentInput[] };
export type WorkbookReply =
  | { kind: 'preview'; preview: ImportPreview }
  | { kind: 'file'; data: ArrayBuffer }
  | { kind: 'error'; message: string };

export function runWorkbookJob(job: WorkbookJob, signal: AbortSignal): Promise<WorkbookReply> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    // Large or malformed workbooks must not block typing, navigation or cancellation.
    const worker = new Worker(new URL('./workbook.worker.ts', import.meta.url), { type: 'module' });
    const cleanup = () => {
      clearTimeout(timeout);
      worker.terminate();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      reject(signal.reason);
    };
    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('Excel 处理超时，请简化文件后重试。'));
    }, 15_000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<WorkbookReply>) => {
      cleanup();
      if (data.kind === 'error') reject(new Error(data.message));
      else resolve(data);
    };
    worker.onerror = () => {
      cleanup();
      reject(new Error('Excel 处理失败，请刷新页面后重试。'));
    };
    worker.postMessage(job, job.kind === 'read' ? [job.data] : []);
  });
}

export async function downloadRoster(
  students: StudentInput[],
  filename: string,
  signal: AbortSignal,
) {
  const result = await runWorkbookJob({ kind: 'write', students }, signal);
  signal.throwIfAborted();
  if (result.kind !== 'file') throw new Error('Excel 导出失败。');
  const url = URL.createObjectURL(
    new Blob([result.data], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
