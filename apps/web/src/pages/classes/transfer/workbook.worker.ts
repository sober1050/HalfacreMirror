import { normalizeError } from '../../../common/errors';
import { readStudentWorkbook, writeStudentWorkbook } from './workbook';
import type { WorkbookJob, WorkbookReply } from './workbook-job';

self.onmessage = ({ data }: MessageEvent<WorkbookJob>) => {
  try {
    if (data.kind === 'read') {
      self.postMessage({
        kind: 'preview',
        preview: readStudentWorkbook(data.data),
      } satisfies WorkbookReply);
    } else {
      const buffer = writeStudentWorkbook(data.students, data.locale);
      self.postMessage({ kind: 'file', data: buffer } satisfies WorkbookReply, {
        transfer: [buffer],
      });
    }
  } catch (cause) {
    self.postMessage({
      kind: 'error',
      error: normalizeError(cause),
    } satisfies WorkbookReply);
  }
};
