Issue-Id: 865
Issue-Severity: MEDIUM
Issue-Module: studio
Issue-Kind: bug
Issue-Source: plan
Issue-Key: studio|rds.cluster-compose-host-endpoint|bug
Issue-Check-Ids: studio.rds-compose-host-endpoints-match-describe
Issue-Commit: b9aae09a3b05db070dc455bb8af918039a850a43

# Show the published Aurora writer port in the Compose host endpoint

> Identified against commit `b9aae09a3b05db070dc455bb8af918039a850a43`. The code may have drifted since; trace the issue to the current code before fixing.

## Description

Studio offers the Aurora cluster's reported Port as the Compose host port. On aws-emulator 1.0.1393 the
writer's actual listener is in DescribeDBClusters.Endpoint. Copying the displayed address can send a SQL
client to an unrelated local database.

## Evidence

- Issue 864, .pm/issue-864/analysis-db-ports.md, measured on 1.0.1393. PostgreSQL returned Endpoint
  127.0.0.1:10026 with Port 5432. MySQL returned 127.0.0.1:10004 with Port 3306. SQL succeeded on the
  writer endpoints. Neither family default was published in the 10001–10064 range.
- Under studio/src/providers/aws/area/services/rds, cluster-api.ts:99-102 reads the two fields separately,
  pages/cluster-page.tsx:91 passes only the numeric Port to components/compose-host-endpoint.tsx:29.
  tests/integration/studio/rds-compose-host.spec.ts:41,58 expects that same Port, so it misses the defect.

## Steps to Reproduce

1. Start the product Compose form with database ports published and emulator 1.0.1393.
2. Create an Aurora PostgreSQL or Aurora MySQL cluster and wait for available.
3. Compare the cluster Connection panel's Compose host endpoint and its copy value with the writer endpoint
   in DescribeDBClusters and the published port range.

## Expected

The displayed and copied Compose host endpoint uses loopback and the published writer port for both families.
The separately reported emulator values remain faithful to the response.

## Out of scope

- The engine Compose check (#864), instance connections and Compose publication settings.
