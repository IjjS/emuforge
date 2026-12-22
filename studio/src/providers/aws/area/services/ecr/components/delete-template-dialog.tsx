import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import type { RequestFailure } from '../../../../../../lib/aws/request';
import { ConfirmNameDialog } from '../../../components/confirm-name-dialog';
import { NameText } from '../../../components/name-text';
import { usePageFlash } from '../../../components/page-flash';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { ValueText } from '../../../components/value-text';
import { DELETE_TEMPLATE, deleteTemplate } from '../template-api';
import { TemplateActionFailure, templateActionFailureItem } from '../template-feedback';
import { TEMPLATES_PATH } from '../template-paths';
import { invalidateTemplateQueries } from '../template-queries';

interface DeleteTemplateDialogProps {
  endpoint: string;
  prefix: string;
  onDismiss: () => void;
  onUnavailable: () => void;
}

export function DeleteTemplateDialog({ endpoint, prefix, onDismiss, onUnavailable }: DeleteTemplateDialogProps) {
  const flash = usePageFlash();
  const queryClient = useQueryClient();
  const pageSignal = usePageSignal();
  const inFlight = useRef(false);
  const retireFailure = useRef<() => void>(undefined);
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ failure: RequestFailure; missing?: boolean }>();
  const unavailable = refusal?.failure.kind === 'not-implemented' || refusal?.missing === true;
  const feedback = refusal && <TemplateActionFailure {...refusal} occurrence={refusal} action="Delete template" />;

  function showFailure(failure: RequestFailure, missing = false) {
    setRefusal({ failure, missing });
    if (failure.kind === 'not-implemented') {
      onUnavailable();
    } else {
      const item = templateActionFailureItem({ failure, action: 'Delete template', missing });
      flash.show([{ ...item, announcedInDialog: true }], (retire) => {
        retireFailure.current = retire;
      });
    }
  }

  async function handleConfirm() {
    if (inFlight.current || unavailable) return;

    const signal = pageSignal();
    inFlight.current = true;
    setPending(true);
    retireFailure.current?.();
    setRefusal(undefined);
    try {
      const outcome = await deleteTemplate(endpoint, prefix, signal);
      if (signal.aborted) return;
      if (outcome.kind === 'missing') {
        showFailure(outcome.failure, true);
        return;
      }

      await invalidateTemplateQueries(queryClient, endpoint, prefix);
      if (!signal.aborted) {
        flash.handOver(TEMPLATES_PATH, [
          {
            type: 'success',
            content: (
              <>
                Deleted template <ValueText kind="name" value={outcome.template.prefix} />.
              </>
            ),
          },
        ]);
      }
    } catch (error) {
      if (!signal.aborted) showFailure(failureOf(error, DELETE_TEMPLATE));
    } finally {
      if (!signal.aborted) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  return (
    <ConfirmNameDialog
      visible
      header={
        <>
          Delete template <NameText name={prefix} />?
        </>
      }
      body={
        <>
          Type <ValueText kind="name" value={prefix} /> to delete this repository creation template. This removes the
          stored template.
        </>
      }
      label="Prefix"
      name={prefix}
      action="Delete"
      pending={pending}
      unavailable={unavailable ? feedback : undefined}
      feedback={unavailable ? undefined : feedback}
      onConfirm={() => void handleConfirm()}
      onDismiss={() => {
        if (!inFlight.current) onDismiss();
      }}
    />
  );
}
