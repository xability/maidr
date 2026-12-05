import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
} from '@mui/material';
import { useLocale } from '@state/hook/useLocale';
import { useModalContainer } from '@state/hook/useModalContainer';
import { useViewModel, useViewModelState } from '@state/hook/useViewModel';
import React, { useId } from 'react';

/**
 * Asks before the chart's connect key disconnects the tactile display.
 *
 * An alert dialog, so a screen reader reads the question and the device it
 * names as soon as it opens. Disconnect has focus: a reader who pressed the
 * key meaning to disconnect confirms with Enter, and one who did not leaves
 * with Escape or Cancel and keeps the display.
 */
const TactileDisconnect: React.FC = () => {
  const id = useId();
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;
  const { t } = useLocale();
  const viewModel = useViewModel('tactileConnection');
  const { deviceName } = useViewModelState('tactileConnection');
  const { modalRef, container } = useModalContainer();

  return (
    <Dialog
      id={id}
      role="alertdialog"
      open={true}
      onClose={() => viewModel.cancelDisconnect()}
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      maxWidth="xs"
      fullWidth
      disablePortal
      ref={modalRef}
      container={container}
    >
      <DialogTitle id={titleId} sx={{ fontWeight: 'bold' }}>
        {t('tactile.disconnectTitle')}
      </DialogTitle>
      <DialogContent>
        <DialogContentText id={bodyId}>
          {t('tactile.disconnectBody', { device: deviceName })}
        </DialogContentText>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={() => viewModel.cancelDisconnect()}>
          {t('tactile.disconnectCancel')}
        </Button>
        <Button
          variant="contained"
          color="primary"
          autoFocus
          onClick={() => viewModel.confirmDisconnect()}
        >
          {t('tactile.disconnectConfirm')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default TactileDisconnect;
