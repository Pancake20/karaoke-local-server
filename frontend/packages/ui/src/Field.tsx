import { useId } from 'react';
import type { InputHTMLAttributes, ReactNode, TextareaHTMLAttributes } from 'react';

export interface FieldProps {
  label?: string;
  htmlFor?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, hint, error, required, children, className }: FieldProps) {
  return (
    <div className={['kk-field', className].filter(Boolean).join(' ')}>
      {label ? (
        <label className="kk-label" htmlFor={htmlFor}>
          {label}
          {required ? (
            <span className="kk-required" aria-hidden="true">
              {' '}
              *
            </span>
          ) : null}
        </label>
      ) : null}
      {children}
      {error ? (
        <p className="kk-error-text" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="kk-hint">{hint}</p>
      ) : null}
    </div>
  );
}

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string;
  fieldClassName?: string;
}

export function TextInput({ label, hint, error, fieldClassName, id, required, ...rest }: TextInputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <Field label={label} htmlFor={inputId} hint={hint} error={error} required={required} className={fieldClassName}>
      <input
        id={inputId}
        className="kk-input"
        aria-invalid={error ? 'true' : undefined}
        aria-required={required || undefined}
        required={required}
        {...rest}
      />
    </Field>
  );
}

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string;
  fieldClassName?: string;
}

export function TextArea({ label, hint, error, fieldClassName, id, required, ...rest }: TextAreaProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <Field label={label} htmlFor={inputId} hint={hint} error={error} required={required} className={fieldClassName}>
      <textarea
        id={inputId}
        className="kk-textarea"
        aria-invalid={error ? 'true' : undefined}
        aria-required={required || undefined}
        required={required}
        {...rest}
      />
    </Field>
  );
}

export interface CheckboxFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
}

export function CheckboxField({ label, id, ...rest }: CheckboxFieldProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  return (
    <label className="kk-checkbox-row" htmlFor={inputId}>
      <input id={inputId} type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}
