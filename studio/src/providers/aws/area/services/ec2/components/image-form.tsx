import Alert, { type AlertProps } from '@cloudscape-design/components/alert';
import Button, { type ButtonProps } from '@cloudscape-design/components/button';
import Form from '@cloudscape-design/components/form';
import Header from '@cloudscape-design/components/header';
import SpaceBetween from '@cloudscape-design/components/space-between';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { DiscardDialog, type DiscardAnswer } from '../../../components/discard-dialog';
import { IMAGES_PATH } from '../image-format';
import type { ImageWrite } from '../image-write';

interface ImageFormProps {
  title: string;
  description: ReactNode;
  /** The submit button, and what it says while the request is in flight. */
  action: string;
  pendingText: string;
  write: ImageWrite;
  /** Whether anything entered would be lost, which "Cancel" asks about. */
  changed: boolean;
  onSubmit: () => void;
  children: ReactNode;
}

/** The frame of the two forms that make an image: its heading, its actions, a refusal and leaving it. */
export function ImageForm({
  title,
  description,
  action,
  pendingText,
  write,
  changed,
  onSubmit,
  children,
}: ImageFormProps) {
  const navigate = useNavigate();
  const { pending, failure, unavailable } = write;
  const [asking, setAsking] = useState(false);
  const [kept, setKept] = useState(0);
  const cancelRef = useRef<ButtonProps.Ref>(null);
  const failureRef = useRef<AlertProps.Ref>(null);

  useEffect(() => {
    if (kept > 0) cancelRef.current?.focus();
  }, [kept]);
  useEffect(() => {
    if (failure !== undefined) failureRef.current?.focus();
  }, [failure]);

  const handleCancel = () => {
    if (pending) return;
    if (changed) setAsking(true);
    else void navigate(IMAGES_PATH);
  };

  const handleDiscardAnswer = (answer: DiscardAnswer) => {
    setAsking(false);
    if (answer === 'discard') void navigate(IMAGES_PATH);
    else setKept((count) => count + 1);
  };

  return (
    <SpaceBetween size="l">
      <Header variant="h1" description={description}>
        {title}
      </Header>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (!asking && !pending && !unavailable) onSubmit();
        }}
      >
        <Form
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button ref={cancelRef} variant="link" formAction="none" disabled={pending} onClick={handleCancel}>
                Cancel
              </Button>
              <Button variant="primary" loading={pending} loadingText={pendingText} disabled={unavailable}>
                {action}
              </Button>
            </SpaceBetween>
          }
        >
          <SpaceBetween size="l">
            {children}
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
