import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Button,
  Description,
  Input,
  Label,
  Table,
  TextArea,
  TextField,
  toast,
} from '@heroui/react';
import { ChevronLeft, ChevronRight, Download, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import {
  studentSchema,
  type Classroom,
  type Student,
  type StudentInput,
} from '@halfacre/contracts';
import { errorMessage, request } from '../api';
import { AppModal, EmptyState, ErrorNotice } from '../components';
import { DataTable, ListToolbar } from '../framework/DataTable';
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
      if (active.current && !abort.signal.aborted) toast.danger(errorMessage(cause));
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
    if (!editing || pending) return;
    const parsed = studentSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查学生信息。');
      return;
    }
    setPending(true);
    setFormError(null);
    try {
      await request(editing === 'new' ? path : `${path}/${editing.id}`, {
        method: editing === 'new' ? 'POST' : 'PATCH',
        body: parsed.data,
      });
      if (!active.current) return;
      setEditing(null);
      toast.success(editing === 'new' ? '学生已添加' : '学生信息已更新');
      await students.reload();
      if (active.current) await onChanged();
    } catch (cause) {
      if (active.current) setFormError(errorMessage(cause));
    } finally {
      if (active.current) setPending(false);
    }
  }
  async function remove() {
    if (!deleteTarget || pending) return;
    setPending(true);
    setFormError(null);
    try {
      await request(`${path}/${deleteTarget.id}`, { method: 'DELETE' });
      if (!active.current) return;
      setDeleteTarget(null);
      toast.success('学生已删除');
      await students.reload();
      if (active.current) await onChanged();
    } catch (cause) {
      if (active.current) setFormError(errorMessage(cause));
    } finally {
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
                  variant="secondary"
                  isPending={exporting}
                  onPress={() => void exportStudents()}
                  aria-label="导出当前班级全部学生"
                >
                  <Download size={16} />
                  导出 Excel
                </Button>
              ),
              import: (
                <Button variant="secondary" onPress={() => setImportOpen(true)}>
                  <Upload size={16} />
                  导入学生
                </Button>
              ),
              create: (
                <Button onPress={() => edit('new')}>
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
            <>
              <span>
                共 {students.items.length} 条 · 第 {currentPage} / {totalPages} 页
              </span>
              <div className="row-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={currentPage === 1}
                  onPress={() => setPage(currentPage - 1)}
                >
                  <ChevronLeft size={16} />
                  上一页
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  isDisabled={currentPage === totalPages}
                  onPress={() => setPage(currentPage + 1)}
                >
                  下一页
                  <ChevronRight size={16} />
                </Button>
              </div>
            </>
          )
        }
      >
        <Table.Header>
          <Table.Column>学号</Table.Column>
          <Table.Column isRowHeader>姓名</Table.Column>
          <Table.Column>备注</Table.Column>
          <Table.Column>操作</Table.Column>
        </Table.Header>
        <Table.Body
          items={students.items.slice((currentPage - 1) * pageSize, currentPage * pageSize)}
          renderEmptyState={() => (
            <EmptyState
              description={
                students.loading
                  ? '正在读取学生'
                  : students.submittedPath !== path
                    ? '没有找到匹配的学生'
                    : '暂无学生，点击「添加学生」开始'
              }
            />
          )}
        >
          {(student) => (
            <Table.Row id={student.id}>
              <Table.Cell>
                <span className="student-number">{student.studentNumber || '—'}</span>
              </Table.Cell>
              <Table.Cell>
                <strong className="student-name">{student.name}</strong>
              </Table.Cell>
              <Table.Cell>
                <span className="student-notes">
                  {student.notes || <span className="muted">未填写</span>}
                </span>
              </Table.Cell>
              <Table.Cell>
                <div className="row-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`编辑学生${student.name}`}
                    onPress={() => edit(student)}
                  >
                    <Pencil size={14} />
                    编辑
                  </Button>
                  <Button
                    size="sm"
                    variant="danger-soft"
                    isIconOnly
                    aria-label={`删除学生${student.name}`}
                    onPress={() => {
                      setDeleteTarget(student);
                      setFormError(null);
                    }}
                  >
                    <Trash2 size={15} />
                  </Button>
                </div>
              </Table.Cell>
            </Table.Row>
          )}
        </Table.Body>
      </DataTable>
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
          <TextField
            name="name"
            isRequired
            isDisabled={pending}
            value={values.name}
            onChange={(name) => setValues((current) => ({ ...current, name }))}
          >
            <Label>姓名</Label>
            <Input autoFocus maxLength={60} placeholder="请输入学生姓名" />
          </TextField>
          <TextField
            name="studentNumber"
            isDisabled={pending}
            value={values.studentNumber}
            onChange={(studentNumber) => setValues((current) => ({ ...current, studentNumber }))}
          >
            <Label>学号</Label>
            <Input maxLength={40} placeholder="选填" />
          </TextField>
          <TextField
            name="notes"
            isDisabled={pending}
            value={values.notes}
            onChange={(notes) => setValues((current) => ({ ...current, notes }))}
          >
            <Label>备注</Label>
            <TextArea rows={3} maxLength={500} placeholder="选填" />
            <Description>{values.notes.length} / 500</Description>
          </TextField>
          <div className="form-actions">
            <Button variant="secondary" isDisabled={pending} onPress={() => setEditing(null)}>
              取消
            </Button>
            <Button type="submit" isPending={pending}>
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
          <Button variant="secondary" isDisabled={pending} onPress={() => setDeleteTarget(null)}>
            取消
          </Button>
          <Button variant="danger" isPending={pending} onPress={() => void remove()}>
            确认删除
          </Button>
        </div>
      </AppModal>
    </>
  );
}
