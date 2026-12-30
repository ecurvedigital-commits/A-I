import { useState } from 'react';
import { Box, MenuItem, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import { Controller, type Control, type FieldPath, type FieldValues } from 'react-hook-form';
import { isGfc, isLogs, showFolder } from '@pims/shared';
import { useFolders, type useStage } from '../hooks/data';

const sectionOf = (folder: string) => folder.split('\\')[0];
/** First DPR or GFC, then one of its folders. Not shown for projects without the standard folders. */
export function FolderInput<T extends FieldValues>({ control, name, projectId, stage }: { control: Control<T, any, any>; name: FieldPath<T>; projectId: string; /** For tasks: DPR first, then GFC. */ stage?: ReturnType<typeof useStage>['data'] }) {
  const folders = (useFolders(projectId).data ?? []).filter((f) => !isLogs(f));
  const [chosen, setChosen] = useState('');
  if (!folders.length) return null;
  const sections = [...new Set(folders.map(sectionOf))];
  return (
    <Controller control={control} name={name} render={({ field, fieldState }) => {
      const value = folders.find((f) => f === field.value) ?? '';
      const section = chosen || sections.find((s) => s === sectionOf(field.value ?? '')) || (stage?.gfcOpen && sections.find(isGfc)) || sections[0];
      return (
        <Stack sx={{ gap: 1 }}>
          <Box sx={{ display: 'grid', gap: 1.5, alignItems: 'start', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <ToggleButtonGroup exclusive fullWidth color="primary" size="small" value={section} aria-label="Part of the project" onChange={(_e, next: string | null) => { if (next) { setChosen(next); field.onChange(''); } }}>
            {sections.map((s) => <ToggleButton key={s} value={s} disabled={isGfc(s) && stage?.gfcOpen === false} sx={{ textTransform: 'none', fontWeight: 600 }}>{showFolder(s)}</ToggleButton>)}
          </ToggleButtonGroup>
          <TextField select required fullWidth label={`Folder in ${showFolder(section)}`} value={value} inputRef={field.ref} onBlur={field.onBlur} onChange={field.onChange} error={!!fieldState.error} helperText={fieldState.error?.message}>
            {folders.filter((f) => sectionOf(f) === section).map((f) => <MenuItem key={f} value={f}>{f.slice(section.length + 1)}</MenuItem>)}
          </TextField>
          </Box>
          {stage?.gfcOpen === false && <Typography variant="body2" color="text.secondary">GFC opens when all DPR tasks are completed ({stage.completed} of {stage.total} so far).</Typography>}
        </Stack>
      );
    }} />
  );
}
