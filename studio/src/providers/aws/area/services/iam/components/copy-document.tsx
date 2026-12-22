import CopyToClipboard from '@cloudscape-design/components/copy-to-clipboard';

export function CopyDocument({ text, disabled = false }: { text: string; disabled?: boolean }) {
  return (
    <CopyToClipboard
      textToCopy={text}
      copyButtonText="Copy document"
      copySuccessText="Document copied"
      copyErrorText="Document could not be copied"
      popoverRenderWithPortal={false}
      disabled={disabled}
    />
  );
}
