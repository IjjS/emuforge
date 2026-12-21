type DestinationKind = 'sqs' | 'sns' | 'logs' | 'lambda';

export interface TargetAccessIdentity {
  kind: DestinationKind;
  /** The destination ARN, in plain group form for Logs. */
  arn: string;
  name: string;
  account: string;
  ruleArn: string;
  ruleName: string;
  eventBusName: string;
}

const resourceArn = /^arn:([a-z0-9-]+):([a-z0-9-]+):([a-z0-9-]+):([0-9]{12}):(\S+)$/;
const ruleResource = /^rule\/(?:(.+)\/)?([A-Za-z0-9._-]{1,64})$/;
const busName = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
const queueOrTopicName = /^[A-Za-z0-9_-]+(?:\.fifo)?$/;
const logGroupResource = /^log-group:([A-Za-z0-9._/#-]+)(?::\*)?$/;
const functionResource = /^function:([A-Za-z0-9_-]{1,64})$/;

function destinationName(service: string, resource: string): { kind: DestinationKind; name: string } | undefined {
  switch (service) {
    case 'sqs':
    case 'sns':
      if (queueOrTopicName.test(resource)) return { kind: service, name: resource };
      break;
    case 'logs': {
      const name = logGroupResource.exec(resource)?.[1];
      if (name !== undefined) return { kind: service, name };
      break;
    }
    case 'lambda': {
      const name = functionResource.exec(resource)?.[1];
      if (name !== undefined) return { kind: service, name };
      break;
    }
  }
}

/** Recognize a destination in the saved rule's partition, region and account. */
export function classifyTargetAccess(
  ruleArn: string | undefined,
  targetArn: string | undefined,
): TargetAccessIdentity | undefined {
  if (ruleArn === undefined || targetArn === undefined) return undefined;
  const rule = resourceArn.exec(ruleArn);
  const target = resourceArn.exec(targetArn);
  if (rule === null || target === null) return undefined;

  const [, partition, service, region, account, rulePath] = rule;
  const [, targetPartition, targetService, targetRegion, targetAccount, targetPath] = target;
  if (
    service !== 'events' ||
    targetPartition !== partition ||
    targetRegion !== region ||
    account === undefined ||
    targetAccount !== account ||
    rulePath === undefined ||
    targetService === undefined ||
    targetPath === undefined
  ) {
    return undefined;
  }

  const ruleParts = ruleResource.exec(rulePath);
  if (ruleParts === null) return undefined;
  const [, eventBusName = 'default', ruleName] = ruleParts;
  if (ruleName === undefined || !busName.test(eventBusName)) return undefined;
  const destination = destinationName(targetService, targetPath);
  if (destination === undefined) return undefined;

  return {
    ...destination,
    arn: destination.kind === 'logs' ? targetArn.replace(/:\*$/, '') : targetArn,
    account,
    ruleArn,
    ruleName,
    eventBusName,
  };
}
