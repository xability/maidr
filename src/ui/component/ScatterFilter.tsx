import {
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormLabel,
} from '@mui/material';
import { useLocale } from '@state/hook/useLocale';
import { useModalContainer } from '@state/hook/useModalContainer';
import { useViewModel, useViewModelState } from '@state/hook/useViewModel';
import React, { useId } from 'react';

/**
 * Chooses which categories of a scatter plot to include: a checkbox for each,
 * and one for them all.
 *
 * Nothing changes until the reader applies it, so they can clear every box on
 * the way to checking one. Applying with none checked keeps the dialog open
 * and says why.
 */
const ScatterFilter: React.FC = () => {
  const id = useId();
  const titleId = `${id}-title`;
  const hintId = `${id}-hint`;
  const { t } = useLocale();
  const viewModel = useViewModel('scatterFilter');
  const { label, levels, refusals } = useViewModelState('scatterFilter');
  const { modalRef, container } = useModalContainer();

  const includedCount = levels.filter(level => level.included).length;
  const allIncluded = includedCount === levels.length;
  const someIncluded = includedCount > 0 && !allIncluded;

  // A checkbox does nothing with Enter outside a form, and a form here could
  // sit inside one of the host page's.
  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      viewModel.apply();
    }
  };

  return (
    <Dialog
      id={id}
      open={true}
      onClose={() => viewModel.cancel()}
      aria-labelledby={titleId}
      aria-describedby={hintId}
      maxWidth="xs"
      fullWidth
      disablePortal
      ref={modalRef}
      container={container}
    >
      <DialogTitle id={titleId} sx={{ fontWeight: 'bold' }}>
        {t('dialogs.scatterFilterTitle')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id={hintId} sx={{ mb: 2 }}>
          {t('dialogs.scatterFilterHint')}
        </DialogContentText>
        <FormControl component="fieldset" fullWidth onKeyDown={handleKeyDown}>
          <FormLabel component="legend">{label ?? t('dialogs.scatterFilterGroups')}</FormLabel>
          <FormGroup>
            <FormControlLabel
              label={t('dialogs.scatterFilterAll')}
              control={(
                <Checkbox
                  autoFocus
                  checked={allIncluded}
                  indeterminate={someIncluded}
                  // MUI only draws the mixed state. A screen reader hears it
                  // from the input itself, which has no attribute for it.
                  slotProps={{
                    input: {
                      ref: (input: HTMLInputElement | null) => {
                        if (input) {
                          input.indeterminate = someIncluded;
                        }
                      },
                    },
                  }}
                  onChange={() => viewModel.setAllIncluded(!allIncluded)}
                />
              )}
            />
            {levels.map((level, index) => (
              <FormControlLabel
                key={level.name}
                label={level.name}
                sx={{ ml: 2 }}
                control={(
                  <Checkbox
                    checked={level.included}
                    onChange={event => viewModel.setIncluded(index, event.target.checked)}
                  />
                )}
              />
            ))}
          </FormGroup>
        </FormControl>
      </DialogContent>
      {/* Outside the scrolling list, so it is in view however long that is. A
          new child each time, so the same refusal twice is announced twice. */}
      <DialogContentText component="div" role="alert" color="error" sx={{ px: 3 }}>
        {refusals > 0 && <span key={refusals}>{t('dialogs.scatterFilterNone')}</span>}
      </DialogContentText>
      <DialogActions>
        <Button variant="outlined" onClick={() => viewModel.cancel()}>
          {t('dialogs.scatterFilterCancel')}
        </Button>
        <Button variant="contained" color="primary" onClick={() => viewModel.apply()}>
          {t('dialogs.scatterFilterApply')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ScatterFilter;
