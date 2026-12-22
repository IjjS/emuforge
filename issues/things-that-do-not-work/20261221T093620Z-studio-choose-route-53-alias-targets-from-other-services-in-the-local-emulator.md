Issue-Id: 806
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: feature
Issue-Source: plan
Issue-Key: studio|route53.records|cross-service-alias-targets
Issue-Check-Ids:
Issue-Commit: f29931ec6bbb9e493e8e99f6782e2e8e7cf66ba1

# Choose Route 53 alias targets from other services in the local emulator

> Identified against commit `f29931ec6bbb9e493e8e99f6782e2e8e7cf66ba1`. The code may have drifted since; trace the issue to the current code before fixing.

## Description
A developer cannot choose a resource of another local service as a Route 53 alias target. Issue 797 covers records in hosted zones. A service such as Elastic Load Balancing can have its own target names and zone IDs. The reference is a direct call to the local emulator using a resource from the service's own list.

## Evidence
On aws-emulator 1.0.1347, ChangeResourceRecordSets accepted an A alias with a zone ID absent from ListHostedZones and a synthetic load balancer name (issue 797, output/logs/797-records-a-simple-alias.log:154–161, A9d and A9e). This establishes acceptance of the pair only. It does not establish a service resource exists or that TestDNSAnswer follows it. At the identified commit, studio/src/providers/aws/area/services/route53/components/record-dialog.tsx:104–163 offers only TTL and values.

## Steps to Reproduce
1. Create a hosted zone and a load balancer in a fresh local emulator.
2. Read the load balancer's DNS name and canonical hosted zone ID through DescribeLoadBalancers.
3. Open the hosted zone in Studio and try to choose that load balancer when creating an A alias.

## Expected
- For other services whose local lists supply usable target pairs, a developer can choose the held target on create and edit, including resources created outside Studio.
- The saved alias reads back with the chosen name and zone ID. Refusals show the emulator's reason.
- Only actual emulator responses support claims about the answer.

## Out of scope
Managing the target resources, real AWS requests and external DNS lookups.
