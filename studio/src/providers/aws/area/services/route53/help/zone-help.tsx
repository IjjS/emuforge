import HelpPanel from '@cloudscape-design/components/help-panel';

export function ZoneHelp() {
  return (
    <HelpPanel header={<h2>Hosted zone</h2>}>
      <p>This page shows one hosted zone: its details, the records it holds and its tags.</p>
      <p>Create or edit one record at a time. Use values or choose a target record in a hosted zone.</p>
      <p>A zone keeps its own NS and SOA records; they can be edited, not deleted.</p>
      <p>Use Test DNS answer to ask the emulator for an answer by name and type in this zone.</p>
    </HelpPanel>
  );
}
