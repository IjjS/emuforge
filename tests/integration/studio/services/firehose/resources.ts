import { SignatureV4 } from '@smithy/signature-v4';
import { request } from 'node:https';
import { randomUUID } from 'node:crypto';
import { until, type World } from './direct';

export async function database(w: World, id = '') {
  const Name = w.name + id;
  let deleted = false;
  async function remove() {
    if (!deleted) {
      await w.glue.deleteDatabase({ Name });
      deleted = true;
    }
  }
  w.own(remove);
  await w.glue.createDatabase({ DatabaseInput: { Name, Description: 'database ' + Name } });
  return { Name, remove };
}
export async function table(w: World, DatabaseName: string, id = '') {
  const Name = w.name + id;
  let deleted = false;
  async function remove() {
    if (!deleted) {
      await w.glue.deleteTable({ DatabaseName, Name });
      deleted = true;
    }
  }
  w.own(remove);
  const TableInput = {
    Name,
    TableType: 'EXTERNAL_TABLE',
    Parameters: { table_type: 'ICEBERG' },
    StorageDescriptor: {
      Columns: [
        { Name: 'id', Type: 'string' },
        { Name: 'day', Type: 'string' },
      ],
      Location: 's3://' + w.name + '/wh/' + Name,
    },
  };
  await w.glue.createTable({ DatabaseName, TableInput });
  return { Name, TableInput, remove };
}
async function network(w: World) {
  let VpcId: string | undefined, SubnetId: string | undefined;
  w.own(async () => {
    if (VpcId) await w.ec2.deleteVpc({ VpcId });
  });
  VpcId = (await w.ec2.createVpc({ CidrBlock: '10.76.0.0/16' })).Vpc!.VpcId!;
  w.own(async () => {
    if (SubnetId) await w.ec2.deleteSubnet({ SubnetId });
  });
  SubnetId = (await w.ec2.createSubnet({ VpcId, CidrBlock: '10.76.1.0/24' })).Subnet!.SubnetId!;
  return { SubnetId, VpcId };
}
// Studio has no load balancer SDK. Sign the Query request for the same loopback endpoint.
export async function services(w: World, count = 1) {
  const { SubnetId } = await network(w);
  const { endpoint, credentials, region } = w.options(),
    url = new URL(endpoint);
  const signer = new SignatureV4({ service: 'elasticloadbalancing', region, credentials, sha256: w.ec2.config.sha256 });
  async function elb(Action: string, input: Record<string, string>) {
    const body = new URLSearchParams({ Action, Version: '2015-12-01', ...input }).toString();
    const signed = await signer.sign({
      method: 'POST',
      protocol: url.protocol,
      hostname: url.hostname,
      path: '/',
      headers: { host: url.host, 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    return new Promise<string>((resolve, reject) => {
      const req = request(url, { method: 'POST', headers: signed.headers, ca: w.ca }, (res) => {
        let xml = '';
        res.on('data', (chunk) => (xml += chunk));
        res.on('end', () =>
          res.statusCode === 200 ? resolve(xml) : reject(new Error(Action + ' failed ' + res.statusCode)),
        );
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  let arn: string | undefined;
  w.own(async () => {
    if (arn) await elb('DeleteLoadBalancer', { LoadBalancerArn: arn });
  });
  arn = (
    await elb('CreateLoadBalancer', { Name: w.name, Type: 'network', Scheme: 'internal', 'Subnets.member.1': SubnetId })
  ).match(/<LoadBalancerArn>([^<]+)/)?.[1];
  if (!arn) throw new Error('Missing load balancer ARN');
  const ids: string[] = [],
    names: string[] = [];
  w.own(async () => {
    if (ids.length) await w.ec2.deleteVpcEndpointServiceConfigurations({ ServiceIds: ids });
  });
  for (let i = 0; i < count; i++) {
    const d = (await w.ec2.createVpcEndpointServiceConfiguration({ NetworkLoadBalancerArns: [arn] }))
      .ServiceConfiguration!;
    ids.push(d.ServiceId!);
    names.push(d.ServiceName!);
  }
  return names[0];
}
export async function cluster(w: World, serverless = false) {
  const { SubnetId, VpcId } = await network(w);
  let GroupId: string | undefined, ClusterArn: string | undefined;
  w.own(async () => {
    if (GroupId) await w.ec2.deleteSecurityGroup({ GroupId });
  });
  GroupId = (await w.ec2.createSecurityGroup({ VpcId, GroupName: w.name, Description: w.name })).GroupId!;
  w.own(async () => {
    if (ClusterArn) await w.kafka.deleteCluster({ ClusterArn });
  });
  ClusterArn = (
    await w.kafka.createClusterV2({
      ClusterName: w.name + (serverless ? 'sl' : ''),
      ...(serverless
        ? {
            Serverless: {
              VpcConfigs: [{ SubnetIds: [SubnetId], SecurityGroupIds: [GroupId] }],
              ClientAuthentication: { Sasl: { Iam: { Enabled: true } } },
            },
          }
        : {
            Provisioned: {
              KafkaVersion: '3.8.x',
              NumberOfBrokerNodes: 1,
              BrokerNodeGroupInfo: {
                ClientSubnets: [SubnetId],
                InstanceType: 'kafka.m5.large',
                SecurityGroups: [GroupId],
              },
            },
          }),
    })
  ).ClusterArn!;
  await until(async () =>
    (await w.kafka.describeClusterV2({ ClusterArn })).ClusterInfo?.State === 'ACTIVE' ? true : undefined,
  );
  return ClusterArn;
}
export async function topic(w: World, ClusterArn: string, id = '') {
  const TopicName = w.name + id;
  w.own(() => w.kafka.deleteTopic({ ClusterArn, TopicName }));
  await w.kafka.createTopic({ ClusterArn, TopicName, PartitionCount: 1, ReplicationFactor: 1 });
  return TopicName;
}
export async function redshift(w: World, id = '') {
  const ClusterIdentifier = w.name + id;
  w.own(() => w.rs.deleteCluster({ ClusterIdentifier, SkipFinalClusterSnapshot: true }));
  await w.rs.createCluster({
    ClusterIdentifier,
    NodeType: 'ra3.xlplus',
    ClusterType: 'single-node',
    MasterUsername: 'awsuser',
    MasterUserPassword: 'Aa1' + randomUUID(),
    DBName: 'dev',
  });
  return until(async () => {
    const c = (await w.rs.describeClusters({ ClusterIdentifier })).Clusters![0];
    return c.Endpoint?.Address && c.ClusterStatus === 'available'
      ? 'jdbc:redshift://' + c.Endpoint.Address + ':' + c.Endpoint.Port + '/' + c.DBName
      : undefined;
  });
}
export async function domain(w: World, es: boolean, id = '') {
  const DomainName = w.name + (es ? 'es' : 'os') + id,
    EBSOptions = { EBSEnabled: true, VolumeType: 'gp3' as const, VolumeSize: 10 };
  let removed = false;
  async function remove() {
    if (removed) return;
    if (es) await w.es.deleteElasticsearchDomain({ DomainName });
    else await w.os.deleteDomain({ DomainName });
    removed = true;
  }
  w.own(remove);
  if (es)
    await w.es.createElasticsearchDomain({
      DomainName,
      ElasticsearchVersion: '7.10',
      ElasticsearchClusterConfig: { InstanceType: 't2.small.elasticsearch', InstanceCount: 1 },
      EBSOptions,
    });
  else
    await w.os.createDomain({
      DomainName,
      EngineVersion: 'OpenSearch_2.11',
      ClusterConfig: { InstanceType: 't3.small.search', InstanceCount: 1 },
      EBSOptions,
    });
  const read = async () =>
    (await (es ? w.es.describeElasticsearchDomain({ DomainName }) : w.os.describeDomain({ DomainName }))).DomainStatus!;
  const d = await until(async () => {
    const v = await read();
    return v.Endpoint && !v.Processing ? v : undefined;
  });
  return { DomainName, read, remove, DomainARN: d.ARN!, ClusterEndpoint: 'https://' + d.Endpoint };
}
export async function collections(w: World) {
  const { name, aoss } = w,
    type = 'encryption';
  w.own(() => aoss.deleteSecurityPolicy({ name, type }));
  await aoss.createSecurityPolicy({
    name,
    type,
    policy: JSON.stringify({
      Rules: [{ ResourceType: 'collection', Resource: ['collection/' + name + '*'] }],
      AWSOwnedKey: true,
    }),
  });
  return async (suffix: string) => {
    let id: string | undefined;
    async function remove() {
      if (id) {
        await aoss.deleteCollection({ id });
        id = undefined;
      }
    }
    w.own(remove);
    id = (await aoss.createCollection({ name: name + suffix, type: 'TIMESERIES' })).createCollectionDetail!.id!;
    const endpoint = await until(async () => {
      const d = (await aoss.batchGetCollection({ ids: [id!] })).collectionDetails?.[0];
      return d?.status === 'ACTIVE' ? d.collectionEndpoint : undefined;
    });
    return { id, endpoint, remove };
  };
}
