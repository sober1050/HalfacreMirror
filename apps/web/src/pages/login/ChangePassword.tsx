import { PasswordLogoutError } from '../../api/session-coordinator';
import { localizedMessage } from '../../components/LocalizedText';
import { useEffect, useRef, useState } from 'react';
import { App, Button, Form, Input } from 'antd';
import { changePasswordSchema } from '@halfacre/contracts';
import { useTranslation } from 'react-i18next';
import { t } from '../../locales';
import { authenticationApi } from '../../api/authentication';
import { normalizeError, type AppError } from '../../api/client';
import { AppModal, ErrorNotice } from '../../components';
import { contractRule } from '../../components/form-validation';
import { validationError } from '../../common/errors';
export function ChangePassword({ open, onClose }: { open: boolean; onClose: () => void }) {
  useTranslation();
  const { message } = App.useApp();
  const [passwordSaved, setPasswordSaved] = useState(false);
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

  async function save(values: {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  }) {
    if (submitting.current) return;
    const parsed = changePasswordSchema.safeParse(values);
    if (!parsed.success) {
      setError(validationError(parsed.error));
      return;
    }
    submitting.current = true;
    setPending(true);
    setError(null);
    try {
      await authenticationApi.changePassword(parsed.data);
      if (!active.current) return;
      onClose();
      void message.success(
        localizedMessage('navigation:passwordUpdatedPleaseSignInWithYourNewPassword'),
      );
    } catch (cause) {
      if (active.current) {
        if (cause instanceof PasswordLogoutError) {
          setPasswordSaved(true);
          setError(normalizeError(cause.cause));
        } else setError(normalizeError(cause));
      }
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
      {passwordSaved ? (
        <div className="form-grid">
          <p role="status">{t('sessions:passwordSavedLogoutFailed')}</p>
          <Button
            loading={pending}
            onClick={() => {
              if (submitting.current) return;
              submitting.current = true;
              setPending(true);
              void authenticationApi
                .logout()
                .catch((cause: unknown) => {
                  if (active.current) setError(normalizeError(cause));
                })
                .finally(() => {
                  submitting.current = false;
                  if (active.current) setPending(false);
                });
            }}
          >
            {t('navigation:signOut')}
          </Button>
        </div>
      ) : (
        <Form
          scrollToFirstError={{ focus: true }}
          className="form-grid"
          layout="vertical"
          noValidate
          key={formKey}
          onFinish={(values) => void save(values)}
        >
          <Form.Item
            name="currentPassword"
            label={t('navigation:currentPassword')}
            htmlFor="current-password"
            rules={[contractRule(changePasswordSchema.shape.currentPassword, true)]}
          >
            <Input.Password
              id="current-password"
              autoComplete="current-password"
              disabled={pending}
              maxLength={128}
            />
          </Form.Item>
          <Form.Item
            name="newPassword"
            label={t('navigation:newPassword')}
            htmlFor="new-password"
            rules={[contractRule(changePasswordSchema.shape.newPassword, true)]}
          >
            <Input.Password
              id="new-password"
              autoComplete="new-password"
              maxLength={128}
              disabled={pending}
              placeholder={t('navigation:passwordLength')}
            />
          </Form.Item>
          <Form.Item
            name="confirmPassword"
            label={t('navigation:confirmNewPassword')}
            htmlFor="confirm-password"
            dependencies={['newPassword']}
            rules={[
              contractRule(changePasswordSchema.shape.newPassword, true),
              ({ getFieldValue }) => ({
                validator: (_, value: string) =>
                  !value || value === getFieldValue('newPassword')
                    ? Promise.resolve()
                    : Promise.reject(localizedMessage('errors:PASSWORD_MISMATCH')),
              }),
            ]}
          >
            <Input.Password
              id="confirm-password"
              autoComplete="new-password"
              maxLength={128}
              disabled={pending}
            />
          </Form.Item>
          <div className="form-actions">
            <Button onClick={onClose} disabled={pending}>
              {t('navigation:cancel')}
            </Button>
            <Button type="primary" htmlType="submit" loading={pending}>
              {t('navigation:saveNewPassword')}
            </Button>
          </div>
        </Form>
      )}
    </AppModal>
  );
}
