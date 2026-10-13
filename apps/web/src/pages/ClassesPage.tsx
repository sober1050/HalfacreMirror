import { useEffect, useRef, useState, type FormEvent } from 'react';
import { App, Button, Input, Spin } from 'antd';
import { GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react';
import { classSchema, type Classroom } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { errorMessage, request } from '../api';
import { AppModal, EmptyState, ErrorNotice } from '../components';
import { ListToolbar } from '../framework/DataTable';
import { useRemoteList } from '../hooks/useRemoteList';
import { ClassStudents } from './ClassStudents';
import './classes.css';

export function ClassesPage() {
  const { message } = App.useApp();
  const classes = useRemoteList<Classroom>('/classes');
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Classroom | 'new' | null>(null);
  const [name, setName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Classroom | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const active = useRef(true);
  const saving = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const selected =
    classes.items.find((item) => item.id === params.get('class')) ?? classes.items[0];

  function edit(target: Classroom | 'new') {
    setEditing(target);
    setName(target === 'new' ? '' : target.name);
    setFormError(null);
  }
  function searchClasses() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    void classes.search(query.size ? `/classes?${query}` : '/classes');
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || saving.current) return;
    const parsed = classSchema.safeParse({ name });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? '请检查班级名称。');
      return;
    }
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      const saved = await request<Classroom>(
        editing === 'new' ? '/classes' : `/classes/${editing.id}`,
        {
          method: editing === 'new' ? 'POST' : 'PATCH',
          body: parsed.data,
        },
      );
      if (!active.current) return;
      setEditing(null);
      setParams({ class: saved.id }, { replace: true });
      // Show the saved class even when its name no longer matches the previous search.
      setSearch('');
      await classes.search('/classes');
      if (active.current) void message.success(editing === 'new' ? '班级已创建' : '班级名称已更新');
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
      await request(`/classes/${deleteTarget.id}`, { method: 'DELETE' });
      if (!active.current) return;
      setDeleteTarget(null);
      setParams({}, { replace: true });
      await classes.reload();
      if (active.current) void message.success('班级及班内学生已删除');
    } catch (cause) {
      if (active.current) setFormError(errorMessage(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <>
      <div className="classes-layout">
        <aside className="surface class-picker" aria-label="我的班级">
          <div className="class-picker-heading">
            <h2>我的班级</h2>
            <span>{classes.items.length} 个</span>
          </div>
          <ListToolbar
            search={{
              label: '搜索班级',
              placeholder: '搜索班级名称',
              value: search,
              onChange: setSearch,
            }}
            onSearch={searchClasses}
            searchLabel="查询班级"
            loading={classes.loading}
            actions={{
              create: (
                <Button type="primary" onClick={() => edit('new')}>
                  <Plus size={16} />
                  创建班级
                </Button>
              ),
            }}
          />
          {classes.error && (
            <ErrorNotice message={classes.error} retry={() => void classes.reload()} />
          )}
          {classes.loading && (
            <div className="class-picker-loading" role="status">
              <Spin size="small" />
              正在加载班级…
            </div>
          )}
          <nav className="class-picker-list" aria-label="班级列表" aria-busy={classes.loading}>
            {classes.items.map((item) => (
              <Button
                key={item.id}
                type="text"
                className={`class-choice ${selected?.id === item.id ? 'selected' : ''}`}
                aria-current={selected?.id === item.id ? 'true' : undefined}
                onClick={() => setParams({ class: item.id }, { replace: true })}
              >
                <GraduationCap size={18} aria-hidden="true" />
                <span className="class-choice-name">{item.name}</span>
                <span className="class-choice-count">{item.studentCount} 人</span>
              </Button>
            ))}
            {!classes.loading && !classes.error && !classes.items.length && (
              <EmptyState
                description={
                  classes.submittedPath === '/classes'
                    ? '暂无班级，点击「创建班级」开始'
                    : '没有找到匹配的班级'
                }
              />
            )}
          </nav>
          <p className="class-privacy-note">班级和学生仅当前账户可见</p>
        </aside>
        <section className="class-detail" aria-label="班级详情">
          {selected ? (
            <>
              <div className="surface class-detail-heading">
                <div>
                  <h2>{selected.name}</h2>
                  <p>学生名册 · 共 {selected.studentCount} 人</p>
                </div>
                <div className="row-actions">
                  <Button type="default" onClick={() => edit(selected)}>
                    <Pencil size={15} />
                    编辑班级
                  </Button>
                  <Button
                    danger
                    onClick={() => {
                      setDeleteTarget(selected);
                      setFormError(null);
                    }}
                  >
                    <Trash2 size={15} />
                    删除班级
                  </Button>
                </div>
              </div>
              <ClassStudents key={selected.id} classroom={selected} onChanged={classes.reload} />
            </>
          ) : (
            <div className="surface class-welcome">
              <GraduationCap size={44} strokeWidth={1.3} aria-hidden="true" />
              <h2>{classes.loading ? '正在读取班级' : '从一个班级开始'}</h2>
              <p>
                {classes.error
                  ? '班级暂时无法加载，请重试。'
                  : '在左侧创建或选择班级，管理学生名册。'}
              </p>
            </div>
          )}
        </section>
      </div>
      <AppModal
        title={editing === 'new' ? '创建班级' : '编辑班级'}
        open={editing !== null}
        onClose={() => setEditing(null)}
        busy={pending}
      >
        {formError && <ErrorNotice message={formError} />}
        <form className="form-grid" onSubmit={(event) => void save(event)}>
          <div className="form-field">
            <label htmlFor="class-name">班级名称</label>
            <Input
              id="class-name"
              name="name"
              required
              disabled={pending}
              value={name}
              onChange={(event) => setName(event.target.value)}
              autoFocus
              placeholder="如 三年级一班"
              maxLength={60}
            />
          </div>
          <div className="form-actions">
            <Button type="default" disabled={pending} onClick={() => setEditing(null)}>
              取消
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? '创建班级' : '保存修改'}
            </Button>
          </div>
        </form>
      </AppModal>
      <AppModal
        title={`删除班级「${deleteTarget?.name ?? ''}」？`}
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        busy={pending}
        description="该班级及班内全部学生将一并删除，此操作无法撤销。"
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
