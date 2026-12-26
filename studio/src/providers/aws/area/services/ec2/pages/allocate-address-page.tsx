import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Box from '@cloudscape-design/components/box';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Container from '@cloudscape-design/components/container';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { actionFailureItem } from '../../../components/failure-states';
import { usePageFlash, type FlashItem } from '../../../components/page-flash';
import { useShowsResources } from '../../../components/page-resources';
import { TagsField, type TagsFieldRef } from '../../../components/tags-field';
import { failureOf, usePageSignal } from '../../../components/use-token-listing';
import { checkTagRows, type TagRow } from '../../../lib/tag-rows';
import type { ScreenPageProps } from '../../../screens';
import { ADDRESS_OPERATIONS } from '../address-api';
import { ADDRESSES_PATH, ADDRESSES_WORD, ALLOCATE_ADDRESS_TITLE } from '../address-format';
import { useAllocateAddress } from '../address-queries';

/** `/aws/ec2/addresses/allocate`: one address with the emulator's defaults and optional tags. */
export function AllocateAddressPage({ connection }: ScreenPageProps) {
  useShowsResources(ADDRESSES_WORD);
  const navigate = useNavigate();
  const flash = usePageFlash();
  const pageSignal = usePageSignal();
  const { engineOrigin } = connection;
  const allocate = useAllocateAddress(engineOrigin);

  const [tags, setTags] = useState<TagRow[]>([]);
  const [tried, setTried] = useState(false);
  const [pending, setPending] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [failure, setFailure] = useState<FlashItem>();
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(0);
  const busy = useRef(false);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const tagsRef = useRef<TagsFieldRef>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  // A failure takes the focus when it is shown, so a screen reader reads it at once.
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  const checked = checkTagRows(tags);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy.current || asking || unavailable) return;
    setTried(true);
    setFailure(undefined);
    if (checked.firstInvalid !== undefined) {
      tagsRef.current?.focusKey(checked.firstInvalid);
      return;
    }
    const signal = pageSignal();
    busy.current = true;
    setPending(true);
    try {
      const { publicIp, allocationId } = await allocate(
        checked.tags.length === 0 ? {} : { tags: checked.tags },
        signal,
      );
      if (signal.aborted) return;
      flash.handOver(ADDRESSES_PATH, [{ type: 'success', content: `Allocated ${publicIp} (${allocationId}).` }]);
    } catch (error) {
      if (signal.aborted) return;
      busy.current = false;
      setPending(false);
      const reason = failureOf(error, ADDRESS_OPERATIONS.allocateAddress);
      setFailure(actionFailureItem(reason, ALLOCATE_ADDRESS_TITLE, engineOrigin));
      setUnavailable(reason.kind === 'not-implemented');
    }
  };

  const handleCancel = () => {
    if (tags.length > 0) {
      setAsking(true);
    } else {
      void navigate(ADDRESSES_PATH);
    }
  };

  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') {
      void navigate(ADDRESSES_PATH);
    } else {
      setKept((count) => count + 1);
    }
  };

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description="Get a public IP address that stays yours until you release it.">
        {ALLOCATE_ADDRESS_TITLE}
      </Header>
      <form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button
                variant="primary"
                loading={pending}
                loadingText="Allocating Elastic IP address"
                disabled={unavailable || engineOrigin === undefined}
              >
                {ALLOCATE_ADDRESS_TITLE}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            <Container header={<Header variant="h2">Address settings</Header>}>
              <Box variant="p">Use the default VPC domain and network border group.</Box>
              <Box variant="p" color="text-body-secondary">
                Studio leaves the domain, address pool and network border group out of the request.
              </Box>
            </Container>
            <TagsField
              ref={tagsRef}
              rows={tags}
              onChange={setTags}
              errors={tried ? checked.errors : undefined}
              disabled={pending}
            />
            {failure !== undefined && (
              <Alert ref={failureRef} type={failure.type} header={failure.header}>
                {failure.content}
              </Alert>
            )}
          </SpaceBetween>
        </Form>
      </form>
      {asking && <DiscardDialog visible onAnswer={handleDiscardAnswer} />}
    </SpaceBetween>
  );
}
