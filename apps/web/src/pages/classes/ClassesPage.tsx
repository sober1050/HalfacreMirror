import { useAccess } from '../../hooks/useAccess';
import { Access } from '../../components/Access';
import { localizedMessage } from '../../components/LocalizedText';
import { classesApi, classesPath } from '../../api/classes';
import { t } from '../../locales';
import { useTranslation } from 'react-i18next';
import { type AppError, validationError } from '../../common/errors';
import { useEffect, useRef, useState } from 'react';
import { App, Button, Form, Input, Spin } from 'antd';
import { contractRule } from '../../components/form-validation';
import { GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react';
import { classSchema, type ClassInput, type Classroom } from '@halfacre/contracts';
import { useSearchParams } from 'react-router-dom';
import { normalizeError } from '../../api/client';
import { AppModal, EmptyState, ErrorNotice } from '../../components/index';
import { ListToolbar } from '../../components/DataTable/index';
import { useRemoteList } from '../../hooks/useRemoteList';
import { ClassStudents } from './components/ClassStudents';
import './classes.css';

export function ClassesPage() {
  useTranslation();
  const { can } = useAccess();
  const { message } = App.useApp();
  const classes = useRemoteList<Classroom>(classesPath());
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Classroom | 'new' | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<Classroom | null>(null);
  const [pending, setPending] = useState(false);
  const [formError, setFormError] = useState<AppError | null>(null);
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
    setFormKey((key) => key + 1);
    setFormError(null);
  }
  function searchClasses() {
    const query = new URLSearchParams();
    if (search.trim()) query.set('search', search.trim());
    void classes.search(classesPath(query));
  }
  async function save(values: ClassInput) {
    if (!editing || saving.current) return;
    const parsed = classSchema.safeParse(values);
    if (!parsed.success) {
      setFormError(validationError(parsed.error));
      return;
    }
    saving.current = true;
    setPending(true);
    setFormError(null);
    try {
      const saved = await classesApi.save(editing === 'new' ? null : editing.id, parsed.data);
      if (!active.current) return;
      setEditing(null);
      setParams({ class: saved.id }, { replace: true });
      // Show the saved class even when its name no longer matches the previous search.
      setSearch('');
      await classes.search(classesPath());
      if (active.current)
        void message.success(
          editing === 'new'
            ? localizedMessage('classes:classCreated')
            : localizedMessage('classes:classNameUpdated'),
        );
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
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
      await classesApi.remove(deleteTarget.id);
      if (!active.current) return;
      setDeleteTarget(null);
      setParams({}, { replace: true });
      await classes.reload();
      if (active.current)
        void message.success(localizedMessage('classes:classAndItsStudentsDeleted'));
    } catch (cause) {
      if (active.current) setFormError(normalizeError(cause));
    } finally {
      saving.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <>
      <div className="classes-layout">
        <aside className="surface class-picker" aria-label={t('classes:myClasses')}>
          <div className="class-picker-heading">
            <h2>{t('classes:myClasses')}</h2>
            <span>{t('classes:classes', { v0: classes.items.length })}</span>
          </div>
          <ListToolbar
            search={{
              label: t('classes:searchClasses'),
              placeholder: t('classes:searchClassName'),
              value: search,
              onChange: setSearch,
            }}
            onSearch={searchClasses}
            searchLabel={t('classes:findClasses')}
            loading={classes.loading}
            actions={{
              create: (
                <Access action="classes.create">
                  <Button icon={<Plus size={16} />} type="primary" onClick={() => edit('new')}>
                    {t('classes:createClass')}
                  </Button>
                </Access>
              ),
            }}
          />
          {classes.error && (
            <ErrorNotice message={classes.error} retry={() => void classes.reload()} />
          )}
          {classes.loading && !classes.hasLoaded && (
            <div className="class-picker-loading" role="status">
              <Spin size="small" />
              {t('classes:loadingClasses')}
            </div>
          )}
          <nav
            className="class-picker-list"
            aria-label={t('classes:classList')}
            aria-busy={classes.loading}
          >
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
                <span className="class-choice-count">
                  {t('classes:students', { v0: item.studentCount })}
                </span>
              </Button>
            ))}
            {!classes.loading && !classes.error && !classes.items.length && (
              <EmptyState
                description={
                  classes.submittedPath === classesPath()
                    ? t('classes:noClassesYetSelectCreateClassToBegin')
                    : t('classes:noMatchingClasses')
                }
              />
            )}
          </nav>
        </aside>
        <section className="class-detail" aria-label={t('classes:classDetails')}>
          {selected ? (
            <>
              <div className="surface class-detail-heading">
                <div>
                  <h2>{selected.name}</h2>
                  <p>{t('common:studentsCount', { count: selected.studentCount })}</p>
                </div>
                <div className="row-actions">
                  <Access action="classes.update">
                    <Button
                      icon={<Pencil size={15} />}
                      type="default"
                      onClick={() => edit(selected)}
                    >
                      {t('classes:editClass')}
                    </Button>
                  </Access>
                  <Access action="classes.delete">
                    <Button
                      icon={<Trash2 size={15} />}
                      danger
                      onClick={() => {
                        setDeleteTarget(selected);
                        setFormError(null);
                      }}
                    >
                      {t('classes:deleteClass')}
                    </Button>
                  </Access>
                </div>
              </div>
              <ClassStudents key={selected.id} classroom={selected} onChanged={classes.reload} />
            </>
          ) : (
            <div className="surface class-welcome">
              <GraduationCap size={44} strokeWidth={1.3} aria-hidden="true" />
              <h2>
                {classes.loading
                  ? t('classes:loadingClasses2')
                  : classes.error
                    ? t('classes:classesAreTemporarilyUnavailablePleaseRetry')
                    : t('classes:startWithAClass')}
              </h2>
            </div>
          )}
        </section>
      </div>
      <AppModal
        title={editing === 'new' ? t('classes:createClass') : t('classes:editClass')}
        open={editing !== null && can(editing === 'new' ? 'classes.create' : 'classes.update')}
        onClose={() => setEditing(null)}
        busy={pending}
      >
        {formError && <ErrorNotice message={formError} />}
        <Form<ClassInput>
          key={formKey}
          name="class"
          className="form-grid"
          layout="vertical"
          noValidate
          initialValues={{ name: editing && editing !== 'new' ? editing.name : '' }}
          onFinish={(values) => void save(values)}
          scrollToFirstError={{ focus: true }}
        >
          <Form.Item
            name="name"
            label={t('classes:className')}
            rules={[contractRule(classSchema.shape.name, true)]}
          >
            <Input
              disabled={pending}
              autoFocus
              placeholder={t('classes:forExampleGrade3Class1')}
              maxLength={60}
            />
          </Form.Item>
          <div className="form-actions">
            <Button type="default" disabled={pending} onClick={() => setEditing(null)}>
              {t('classes:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {editing === 'new' ? t('classes:createClass') : t('classes:saveChanges')}
            </Button>
          </div>
        </Form>
      </AppModal>
      <AppModal
        title={t('classes:deleteClass2', { v0: deleteTarget?.name ?? '' })}
        open={deleteTarget !== null && can('classes.delete')}
        onClose={() => setDeleteTarget(null)}
        busy={pending}
        description={t('classes:theClassAndAllItsStudentsWillBeDeleted')}
      >
        {formError && <ErrorNotice message={formError} />}
        <div className="form-actions">
          <Button type="default" disabled={pending} onClick={() => setDeleteTarget(null)}>
            {t('classes:cancel')}
          </Button>
          <Button type="primary" danger loading={pending} onClick={() => void remove()}>
            {t('classes:confirmDeletion')}
          </Button>
        </div>
      </AppModal>
    </>
  );
}
