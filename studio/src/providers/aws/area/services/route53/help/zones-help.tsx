import HelpPanel from '@cloudscape-design/components/help-panel';

export function ZonesHelp() {
  return (
    <HelpPanel header={<h2>Hosted zones</h2>}>
      <p>A hosted zone holds the DNS records of one domain name.</p>
      <p>
        The list shows 100 zones at a time, in the order the emulator lists them, which is by ID. Two zones can have the
        same name; the ID tells them apart.
      </p>
      <p>A zone that holds records besides its NS and SOA records cannot be deleted until those records are deleted.</p>
    </HelpPanel>
  );
}
