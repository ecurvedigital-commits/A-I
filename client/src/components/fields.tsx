import type { ReactNode } from 'react';
import { Autocomplete, Checkbox, FormControlLabel, MenuItem, TextField, type TextFieldProps } from '@mui/material';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';

type Base<T extends FieldValues> = { control: Control<T, any, any>; name: FieldPath<T>; label: string };
export interface Option { value: string; label: string }

export function TextInput<T extends FieldValues>({ control, name, label, ...rest }: Base<T> & Omit<TextFieldProps, 'name' | 'label'>) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <TextField {...rest} {...field} value={field.value ?? ''} inputRef={field.ref} label={label} fullWidth error={!!fieldState.error} helperText={fieldState.error?.message ?? rest.helperText} />
    )} />
  );
}
export function NumberInput<T extends FieldValues>({ control, name, label, step = 1, ...rest }: Base<T> & { step?: number } & Omit<TextFieldProps, 'name' | 'label'>) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <TextField {...rest} {...field} value={Number.isNaN(field.value) ? '' : field.value ?? ''} onChange={(e) => field.onChange(e.target.value === '' ? NaN : Number(e.target.value))} inputRef={field.ref} type="number" label={label}
        slotProps={{ htmlInput: { step, min: 0 } }} error={!!fieldState.error} helperText={fieldState.error ? 'Enter a number' : rest.helperText} />
    )} />
  );
}
export const DateInput = <T extends FieldValues>(props: Base<T> & Omit<TextFieldProps, 'name' | 'label'>) =>
  <TextInput {...props} type="date" slotProps={{ inputLabel: { shrink: true } }} />;

export function SelectInput<T extends FieldValues>({ control, name, label, options, helperText, disabled }: Base<T> & { options: Option[]; helperText?: ReactNode; disabled?: boolean }) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <TextField {...field} value={options.some((o) => o.value === field.value) ? field.value : ''} inputRef={field.ref} select label={label} fullWidth disabled={disabled} error={!!fieldState.error} helperText={fieldState.error?.message ?? helperText}>
        {options.map((o) => <MenuItem key={o.value} value={o.value}>{o.label || <em>None</em>}</MenuItem>)}
      </TextField>
    )} />
  );
}
export function MultiInput<T extends FieldValues>({ control, name, label, options }: Base<T> & { options: Option[] }) {
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => (
      <Autocomplete multiple disableCloseOnSelect options={options} value={options.filter((o) => (field.value as string[]).includes(o.value))} onChange={(_e, v) => field.onChange(v.map((o) => o.value))}
        isOptionEqualToValue={(a, b) => a.value === b.value} getOptionLabel={(o) => o.label} getOptionKey={(o) => o.value}
        renderInput={(p) => <TextField {...p} label={label} error={!!fieldState.error} helperText={fieldState.error?.message} />} />
    )} />
  );
}
export function CheckInput<T extends FieldValues>({ control, name, label, disabled }: Base<T> & { disabled?: boolean }) {
  return <Controller control={control} name={name} render={({ field }) => <FormControlLabel disabled={disabled} label={label} control={<Checkbox checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} />} />;
}
export const enumOptions = (values: readonly string[]): Option[] => values.map((v) => ({ value: v, label: v.charAt(0) + v.slice(1).toLowerCase().replaceAll('_', ' ') }));
