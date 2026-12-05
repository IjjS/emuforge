import HelpPanel from '@cloudscape-design/components/help-panel';

export function ZoneHelp() {
  return (
    <HelpPanel header={<h2>Hosted zone</h2>}>
      <p>This page shows one hosted zone: its details, the records it holds and its tags.</p>
      <p>
        Studio's record form creates and edits records that have a TTL and values. Alias records and records with a
        routing policy are shown and can be deleted, not edited.
      </p>
      <p>A zone keeps its own NS and SOA records; they can be edited, not deleted.</p>
    </HelpPanel>
  );
}
