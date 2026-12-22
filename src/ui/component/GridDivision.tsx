import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material';
import { useLocale } from '@state/hook/useLocale';
import { useModalContainer } from '@state/hook/useModalContainer';
import { useViewModel, useViewModelState } from '@state/hook/useViewModel';
import React, { useId } from 'react';

/**
 * The grid size dialog (Shift + G): how many rows and columns a scatter plot's
 * grid is cut into.
 *
 * One text field holds focus throughout, so a size can be typed the moment the
 * dialog opens. The sizes on offer are its listbox: Up and Down move
 * `aria-activedescendant` through them without leaving the field, and Enter
 * applies whichever the reader touched last. The keys are handled here rather
 * than by a scope keymap because hotkeys-js leaves text fields alone.
 */
const GridDivision: React.FC = () => {
  const id = useId();
  const { t } = useLocale();
  const viewModel = useViewModel('gridDivision');
  const { options, selectedIndex, draft, error } = useViewModelState('gridDivision');
  const { modalRef, container } = useModalContainer();

  const optionId = (index: number): string => `${id}-option-${index}`;

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    // Enter that ends an input method's composition is not a confirmation.
    if (event.nativeEvent.isComposing) {
      return;
    }
    switch (event.key) {
      case 'ArrowDown':
        viewModel.moveBy(1);
        break;
      case 'ArrowUp':
        viewModel.moveBy(-1);
        break;
      case 'Enter':
        viewModel.confirm();
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  return (
    <Dialog
      open={true}
      onClose={() => viewModel.hide()}
      aria-labelledby={`${id}-title`}
      maxWidth="xs"
      fullWidth
      disablePortal
      ref={modalRef}
      container={container}
    >
      <DialogTitle id={`${id}-title`} sx={{ fontWeight: 'bold' }}>
        {t('dialogs.gridDivisionTitle')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id={`${id}-help`} sx={{ mb: 2 }}>
          {t('dialogs.gridDivisionHelp')}
        </DialogContentText>
        {/* Above the field, not in its border, where the focus outline cuts it. */}
        <Typography component="label" htmlFor={`${id}-input`} variant="body2">
          {t('dialogs.gridDivisionInput')}
        </Typography>
        <TextField
          id={`${id}-input`}
          fullWidth
          autoFocus
          margin="dense"
          size="small"
          value={draft}
          error={error !== null}
          onChange={event => viewModel.type(event.target.value)}
          onKeyDown={handleKeyDown}
          slotProps={{
            htmlInput: {
              'role': 'combobox',
              'autoComplete': 'off',
              'aria-autocomplete': 'none',
              'aria-haspopup': 'listbox',
              'aria-expanded': true,
              'aria-controls': `${id}-options`,
              'aria-activedescendant': selectedIndex >= 0 ? optionId(selectedIndex) : undefined,
              'aria-describedby': `${id}-help`,
            },
          }}
        />
        {/* Each refusal is a new child, so the same one twice is said twice. */}
        <div aria-live="assertive" aria-atomic="true">
          {error !== null && (
            <Typography key={error.id} variant="body2" color="error">
              {error.text}
            </Typography>
          )}
        </div>
        <Box
          id={`${id}-options`}
          role="listbox"
          aria-label={t('dialogs.gridDivisionOptions')}
          sx={{ mt: 1 }}
        >
          {options.map((option, index) => {
            const isSelected = index === selectedIndex;
            return (
              <Box
                key={option.label}
                id={optionId(index)}
                role="option"
                aria-selected={isSelected}
                // Focus stays in the field, which a press here would take.
                onMouseDown={event => event.preventDefault()}
                onClick={() => viewModel.choose(index)}
                sx={{
                  'px': 1,
                  'py': 0.75,
                  'border': 2,
                  'borderColor': isSelected ? 'primary.main' : 'transparent',
                  'borderRadius': 1,
                  'cursor': 'pointer',
                  'bgcolor': isSelected ? 'action.selected' : 'transparent',
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <Typography variant="body2">{option.label}</Typography>
              </Box>
            );
          })}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={() => viewModel.hide()}>
          {t('dialogs.gridDivisionCancel')}
        </Button>
        <Button variant="contained" onClick={() => viewModel.confirm()}>
          {t('dialogs.gridDivisionApply')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default GridDivision;
