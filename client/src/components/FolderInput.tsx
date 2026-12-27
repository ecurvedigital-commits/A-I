import { useState } from 'react';
import { MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { useFolders } from '../hooks/data';

const sectionOf = (folder: string) => folder.split('\\')[0];
/** First DPR or WORKING, then one of its folders. Not shown for projects without the standard folders. */
export function FolderInput<T extends FieldValues>({ control, name, projectId }: { control: Control<T, any, any>; name: FieldPath<T>; projectId: string }) {
  const folders = useFolders(projectId).data ?? [];
  const [chosen, setChosen] = useState('');
  if (!folders.length) return null;
  const sections = [...new Set(folders.map(sectionOf))];
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const value = folders.find((f) => f === field.value) ?? '';
      const section = chosen || sectionOf(value) || sections[0];
      return (
        <Stack sx={{ gap: 2 }}>
          <ToggleButtonGroup exclusive fullWidth color="primary" size="small" value={section} aria-label="Part of the project" onChange={(_e, next: string | null) => { if (next) { setChosen(next); field.onChange(''); } }}>
            {sections.map((s) => <ToggleButton key={s} value={s} sx={{ textTransform: 'none', fontWeight: 600 }}>{s}</ToggleButton>)}
          </ToggleButtonGroup>
          <TextField select required fullWidth label={`Folder in ${section}`} value={value} inputRef={field.ref} onBlur={field.onBlur} onChange={field.onChange} error={!!fieldState.error} helperText={fieldState.error?.message ?? 'Gives the number. Each folder has its own numbers from 01.'}>
            {folders.filter((f) => sectionOf(f) === section).map((f) => <MenuItem key={f} value={f}>{f.slice(section.length + 1)}</MenuItem>)}
          </TextField>
        </Stack>
      );
    }} />
  );
}
