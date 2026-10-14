import { localizedMessage } from '../../components/LocalizedText';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { App, Button, Input } from 'antd';
import { useTranslation } from 'react-i18next';
import { t } from '../../locales';
import { authenticationApi } from '../../api/authentication';
import { normalizeError, type AppError } from '../../api/client';
import { useSession } from '../../stores/session';
import { AppModal, ErrorNotice } from '../../components';
export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  useTranslation();
  const { clear } = useSession();
  const { message } = App.useApp();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [formKey, setFormKey] = useState(0);
  const submitting = useRef(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (open) {
      setFormKey((key) => key + 1);
      setError(null);
    }
  }, [open]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const values = new FormData(event.currentTarget);
    const currentPassword = String(values.get('currentPassword') ?? '');
    const newPassword = String(values.get('newPassword') ?? '');
    if (newPassword !== values.get('confirmPassword')) {
      setError({ code: 'PASSWORD_MISMATCH' });
      return;
    }
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await authenticationApi.changePassword({ currentPassword, newPassword });
      if (!active.current) return;
      onClose();
      clear();
      void message.success(
        localizedMessage('navigation:passwordUpdatedPleaseSignInWithYourNewPassword'),
      );
    } catch (cause) {
      if (active.current) setError(normalizeError(cause));
    } finally {
      submitting.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <AppModal
      open={open}
      onClose={onClose}
      busy={pending}
      title={t('navigation:changePassword')}
      description={t('navigation:updatingYourPasswordWillEndAllSessionsForThis')}
    >
      {error && (
        <div className="form-alert">
          <ErrorNotice message={error} />
        </div>
      )}
      <form className="form-grid" key={formKey} onSubmit={(event) => void save(event)}>
        <div className="form-field">
          <label htmlFor="current-password">{t('navigation:currentPassword')}</label>
          <Input.Password
            id="current-password"
            name="currentPassword"
            autoComplete="current-password"
            required
            disabled={pending}
            maxLength={128}
          />
        </div>
        <div className="form-field">
          <label htmlFor="new-password">{t('navigation:newPassword')}</label>
          <Input.Password
            id="new-password"
            name="newPassword"
            autoComplete="new-password"
            required
            minLength={12}
            maxLength={128}
            disabled={pending}
            placeholder={t('navigation:atLeast12CharactersALongPassphraseIsRecommended')}
            aria-describedby="new-password-description"
          />
          <p className="field-description" id="new-password-description">
            {t('navigation:enterAPasswordWith12128Characters')}
          </p>
        </div>
        <div className="form-field">
          <label htmlFor="confirm-password">{t('navigation:confirmNewPassword')}</label>
          <Input.Password
            id="confirm-password"
            name="confirmPassword"
            autoComplete="new-password"
            required
            maxLength={128}
            disabled={pending}
          />
        </div>
        <div className="form-actions">
          <Button onClick={onClose} disabled={pending}>
            {t('navigation:cancel')}
          </Button>
          <Button type="primary" htmlType="submit" loading={pending}>
            {t('navigation:saveNewPassword')}
          </Button>
        </div>
      </form>
    </AppModal>
  );
}
