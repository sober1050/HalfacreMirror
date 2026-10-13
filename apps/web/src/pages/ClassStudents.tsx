import { useEffect, useRef, useState, type FormEvent } from 'react';
import { App, Button, Input } from 'antd';
import { Download, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  studentSchema,
  type Classroom,
  type Student,
  type StudentInput,
} from '@halfacre/contracts';
import { errorMessage, request } from '../api';
import { AppModal, ErrorNotice } from '../components';
import { DataTable, ListToolbar, TablePagination } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';
import { rosterFilename } from '../students/import-preview';
import { downloadRoster } from '../students/workbook-job';
import { StudentImportModal } from './StudentImportModal';

const emptyStudent: StudentInput = { name: '', studentNumber: '', notes: '' };
const pageSize = 10;

// Remounted on class changes so requests, search drafts and open forms stay with their class.
export function ClassStudents({
  classroom,
  onChanged,
}: {
  classroom: Classroom;
  onChanged: () => Promise<void>;
}) {
  const { message } = App.useApp();
  const path = `/classes/${classroom.id}/students`;
  const students = useRemoteList<Student>(path);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Student | 'new' | null>(null);
  const [values, setValues] = useState<StudentInput>(emptyStudent);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const exportController = useRef<AbortController | null>(null);
  const active = useRef(true);
  const saving = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      exportController.current?.abort();
    };
  }, []);
  const totalPages = Math.max(1, Math.ceil(students.items.length / pageSize));
  const currentPage = Math.min(page, totalPages);

  async function exportStudents() {
    if (exporting) return;
    const abort = new AbortController();
    exportController.current = abort;
    setExporting(true);
    try {
      // Export the complete current class, independently of search and display pagination.
      const roster = await request<Student[]>(path, { signal: abort.signal });
      await downloadRoster(roster, rosterFilename(classroom.name), abort.signal);
    } catch (cause) {
      if (active.current && !abort.signal.aborted) void message.error(errorMessage(cause));
    } finally {
      if (active.current) setExporting(false);
    }
  }
  async function imported() {
    setSearch('');
    setPage(1);
    await students.search(path);
    if (active.current) await onChanged();
  }

  function edit(target: Student | 'new') {
    setEditing(target);
    setFormError(null);
    setValues(
      target === 'new'
        ? { ...emptyStudent }
        : {
            name: target.name,
            studentNumber: target.studentNumber,
            notes: target.notes,
          },
    );
  }
  function searchStudents() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    setPage(1);
    void students.search(query.size ? `${path}?${query}` : path);
  }
  function resetSearch() {
    setSearch('');
    setPage(1);
    void students.search(path);
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving.current) return;
    const parsed = studentSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查学生信息。');
      return;
    }
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      await request(editing === 'new' ? path : `${path}/${editing.id}`, {
        method: editing === 'new' ? 'POST' : 'PATCH',
        body: parsed.data,
      });
      if (!active.current) return;
      setEditing(null);
      void message.success(editing === 'new' ? '学生已添加' : '学生信息已更新');
      await students.reload();
      if (active.current) await onChanged();
    } catch (cause) {
      if (active.current) setFormError(errorMessage(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }
  async function remove() {
    if (!deleteTarget || saving.current) return;
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      await request(`${path}/${deleteTarget.id}`, { method: 'DELETE' });
      if (!active.current) return;
      setDeleteTarget(null);
      void message.success('学生已删除');
      await students.reload();
      if (active.current) await onChanged();
    } catch (cause) {
      if (active.current) setFormError(errorMessage(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <>
      <DataTable
        label={`${classroom.name}学生列表`}
        loading={students.loading}
        error={students.error}
        onRetry={() => void students.reload()}
        toolbar={
          <ListToolbar
            search={{
              label: '搜索学生',
              placeholder: '搜索学号、姓名或备注',
              value: search,
              onChange: setSearch,
            }}
            actions={{
              extra: (
                <Button
                  type="default"
                  loading={exporting}
                  onClick={() => void exportStudents()}
                  aria-label="导出当前班级全部学生"
                >
                  <Download size={16} />
                  导出 Excel
                </Button>
              ),
              import: (
                <Button type="default" onClick={() => setImportOpen(true)}>
                  <Upload size={16} />
                  导入学生
                </Button>
              ),
              create: (
                <Button type="primary" onClick={() => edit('new')}>
                  <Plus size={16} />
                  添加学生
                </Button>
              ),
            }}
            summary={<span>共 {students.items.length} 名学生</span>}
            onSearch={searchStudents}
            searchLabel="查询学生"
            onReset={resetSearch}
            loading={students.loading}
          />
        }
        pagination={
          totalPages > 1 && (
            <TablePagination
              total={students.items.length}
              page={currentPage}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          )
        }
        dataSource={students.items.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
        emptyDescription={
          students.loading
            ? '正在读取学生'
            : students.submittedPath !== path
              ? '没有找到匹配的学生'
              : '暂无学生，点击「添加学生」开始'
        }
        columns={[
          {
            title: '学号',
            dataIndex: 'studentNumber',
            key: 'studentNumber',
            render: (number: string) => <span className="student-number">{number || '—'}</span>,
          },
          {
            title: '姓名',
            dataIndex: 'name',
            key: 'name',
            rowScope: 'row',
            render: (name: string) => <strong className="student-name">{name}</strong>,
          },
          {
            title: '备注',
            dataIndex: 'notes',
            key: 'notes',
            render: (notes: string) => (
              <span className="student-notes">
                {notes || <span className="muted">未填写</span>}
              </span>
            ),
          },
          {
            title: '操作',
            key: 'actions',
            render: (_, student: Student) => (
              <div className="row-actions">
                <Button
                  size="small"
                  type="text"
                  aria-label={`编辑学生${student.name}`}
                  onClick={() => edit(student)}
                  icon={<Pencil size={14} />}
                >
                  编辑
                </Button>
                <Button
                  size="small"
                  danger
                  aria-label={`删除学生${student.name}`}
                  onClick={() => {
                    setDeleteTarget(student);
                    setFormError(null);
                  }}
                  icon={<Trash2 size={15} />}
                />
              </div>
            ),
          },
        ]}
      />
      {importOpen && (
        <StudentImportModal
          classroom={classroom}
          onClose={() => setImportOpen(false)}
          onImported={imported}
        />
      )}
      <AppModal
        title={editing === 'new' ? '添加学生' : '编辑学生'}
        open={editing !== null}
        onClose={() => setEditing(null)}
        busy={pending}
        description={`所属班级：${classroom.name}。仅姓名必填。`}
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <div className="form-field">
            <label htmlFor="student-name">姓名</label>
            <Input
              id="student-name"
              name="name"
              required
              disabled={pending}
              value={values.name}
              onChange={(event) =>
                setValues((current) => ({ ...current, name: event.target.value }))
              }
              autoFocus
              maxLength={60}
              placeholder="请输入学生姓名"
            />
          </div>
          <div className="form-field">
            <label htmlFor="student-studentNumber">学号</label>
            <Input
              id="student-studentNumber"
              name="studentNumber"
              disabled={pending}
              value={values.studentNumber}
              onChange={(event) =>
                setValues((current) => ({ ...current, studentNumber: event.target.value }))
              }
              maxLength={40}
              placeholder="选填"
            />
          </div>
          <div className="form-field">
            <label htmlFor="student-notes">备注</label>
            <Input.TextArea
              id="student-notes"
              name="notes"
              disabled={pending}
              value={values.notes}
              onChange={(event) =>
                setValues((current) => ({ ...current, notes: event.target.value }))
              }
              rows={3}
              maxLength={500}
              placeholder="选填"
              aria-describedby="student-notes-count"
            />
          </div>
          <p className="field-description" id="student-notes-count">
            {values.notes.length} / 500
          </p>
          <div className="form-actions">
            <Button type="default" disabled={pending} onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? '添加学生' : '保存修改'}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={`删除学生「${deleteTarget?.name ?? ''}」？`}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        busy={pending}
        description="删除后无法恢复该学生信息。"
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button type="default" disabled={pending} onClick={() => setDeleteTarget(null)}>
            取消
          </Button>
          <Button type="primary" danger loading={pending} onClick={() => void remove()}>
            确认删除
          </Button>
        </div>
      </AppModal>
    </>
  );
}
