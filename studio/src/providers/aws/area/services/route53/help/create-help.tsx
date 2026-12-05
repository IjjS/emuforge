import HelpPanel from '@cloudscape-design/components/help-panel';

export function CreateHelp() {
  return (
    <HelpPanel header={<h2>Create hosted zone</h2>}>
      <p>A public zone needs a name. A private zone also needs one VPC that the emulator holds.</p>
      <p>The emulator gives a new zone four name servers, an NS record and an SOA record.</p>
    </HelpPanel>
  );
}
