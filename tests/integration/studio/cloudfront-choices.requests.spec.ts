import { test, expect } from './support/request-check';
import { creationDateText } from './support/service-screens';
import { given, rows } from './services/cloudfront/direct';
import { sources, option, compare, certificate, publicKey, profile, staging } from './services/cloudfront/choices';
test('studio.cloudfront-request-choices-buckets', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);

  const ids: string[] = [];
  for (let i = 0; i < 2; i++) ids.push(await g.bucket());
  for (const filter of ['', g.prefix])
    await compare(
      studio,
      s.bucketChoices(e, 1),
      ids,
      async (ContinuationToken) => {
        const page = await g.s3.listBuckets({ MaxBuckets: 1, Prefix: filter || undefined, ContinuationToken });
        return {
          items: (page.Buckets ?? []).map((b) => {
            const date = b.CreationDate!;
            const zone = new Intl.DateTimeFormat('en-US', { timeZoneName: 'longOffset' })
              .formatToParts(date)
              .find((p) => p.type === 'timeZoneName')!
              .value.slice(3);
            return option(
              b.Name!,
              b.Name!,
              creationDateText(date.toISOString(), {
                offsetMinutes: -date.getTimezoneOffset(),
                label: 'UTC' + (zone || '+00:00'),
              }),
            );
          }),
          next: page.ContinuationToken,
        };
      },
      filter,
    );
});
test('studio.cloudfront-request-choices-acm', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);

  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const { Certificate, PrivateKey } = certificate(Name);
    const { CertificateArn } = await g.acm.importCertificate({ Certificate, PrivateKey: Buffer.from(PrivateKey) });
    g.own(() => g.acm.deleteCertificate({ CertificateArn }));
    ids.push(CertificateArn!);
  }

  await compare(studio, s.certificateChoices(e, 1), ids, async (NextToken) => {
    const page = await g.acm.listCertificates({ MaxItems: 1, NextToken });
    return {
      items: (page.CertificateSummaryList ?? []).map((x: any) =>
        option(x.CertificateArn, x.CertificateArn, x.DomainName),
      ),
      next: page.NextToken,
    };
  });
});
test('studio.cloudfront-request-choices-iam', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);

  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const { Certificate, PrivateKey } = certificate(Name);
    const r = await g.iam.uploadServerCertificate({
      ServerCertificateName: Name,
      CertificateBody: Certificate.toString(),
      PrivateKey,
    });
    g.own(() => g.iam.deleteServerCertificate({ ServerCertificateName: Name }));
    ids.push(r.ServerCertificateMetadata!.ServerCertificateId!);
  }

  await compare(studio, s.serverCertificateChoices(e, 1), ids, async (Marker) => {
    const page = await g.iam.listServerCertificates({ MaxItems: 1, Marker });
    return {
      items: (page.ServerCertificateMetadataList ?? []).map((x: any) =>
        option(x.ServerCertificateId, x.ServerCertificateId, x.ServerCertificateName),
      ),
      next: page.IsTruncated ? page.Marker : undefined,
    };
  });
});
test('studio.cloudfront-request-choices-functions', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);

  const ids: string[] = [];
  const fns = await g.functions(51);
  ids.push(...fns.map((f) => f.arn));
  await compare(studio, s.lambdaFunctionChoices(e), ids, async (Marker) => {
    const page = await g.lambda.listFunctions({ Marker });
    return {
      items: (page.Functions ?? []).map((x) =>
        option(x.FunctionArn!, x.FunctionName!, x.FunctionArn, x.Runtime, x.Description),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-versions', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);

  const [parent, other] = await g.functions(2, 2);
  expect(other.published[0].split(':').pop()).toBe(parent.published[0].split(':').pop());
  await compare(studio, s.publishedVersionChoices(e, parent.arn, 1), parent.published, async (Marker) => {
    const page = await g.lambda.listVersionsByFunction({ FunctionName: parent.arn, Marker, MaxItems: 1 });
    if (!Marker) {
      expect(page.Versions!.length).toBeGreaterThan(0);
      for (const version of page.Versions!) {
        expect(version.FunctionArn).toBe(`${parent.arn}:${version.Version}`);
        expect(parent.published).not.toContain(version.FunctionArn);
      }
    }
    return {
      items: (page.Versions ?? [])
        .filter((x) => parent.published.includes(x.FunctionArn!))
        .map((x) => option(x.FunctionArn!, x.Version!, x.FunctionArn, x.Description)),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-identities', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    ids.push(await g.identity());
  }

  await compare(studio, s.originIdentityChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listCloudFrontOriginAccessIdentities({ MaxItems: 1, Marker }))
      .CloudFrontOriginAccessIdentityList!;
    return { items: (page.Items ?? []).map((x: any) => option(x.Id, x.Id, x.Comment)), next: page.NextMarker };
  });
});
test('studio.cloudfront-request-choices-controls', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    for (const type of ['s3', 'lambda'] as const) {
      const r = await cf.createOriginAccessControl({
        OriginAccessControlConfig: {
          Name: g.name(),
          OriginAccessControlOriginType: type,
          SigningBehavior: 'always',
          SigningProtocol: 'sigv4',
        },
      });
      const Id = r.OriginAccessControl!.Id!;
      g.own(() => cf.deleteOriginAccessControl({ Id, IfMatch: r.ETag }));
      if (type === 's3') ids.push(Id);
    }
  }

  await compare(studio, s.originControlChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listOriginAccessControls({ MaxItems: 1, Marker })).OriginAccessControlList!;
    return {
      items: (page.Items ?? [])
        .filter((x) => x.OriginAccessControlOriginType === 's3')
        .map((x: any) => option(x.Id, x.Id, x.Name, x.OriginAccessControlOriginType, x.SigningBehavior)),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-vpc', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createVpcOrigin({
      VpcOriginEndpointConfig: {
        Name,
        Arn: 'arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/' + Name + '/0123456789abcdef',
        HTTPPort: 80,
        HTTPSPort: 443,
        OriginProtocolPolicy: 'https-only',
      },
    });
    const Id = r.VpcOrigin!.Id!;
    const ready = () =>
      expect.poll(async () => (await cf.getVpcOrigin({ Id })).VpcOrigin!.Status, { timeout: 60000 }).toBe('Deployed');
    g.own(async () => {
      await ready();
      await cf.deleteVpcOrigin({ Id, IfMatch: (await cf.getVpcOrigin({ Id })).ETag });
    });
    await ready();
    ids.push(Id);
  }

  await compare(studio, s.vpcOriginChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listVpcOrigins({ MaxItems: 1, Marker })).VpcOriginList!;
    return {
      items: (page.Items ?? []).map((x: any) => option(x.Id, x.Id, x.Name, x.Status, x.AccountId)),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-keys', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createKeyGroup({ KeyGroupConfig: { Name, Items: [await publicKey(g)], Comment: g.name() } });
    const Id = r.KeyGroup!.Id!;
    g.own(() => cf.deleteKeyGroup({ Id, IfMatch: r.ETag }));
    ids.push(Id);
  }

  await compare(studio, s.keyGroupChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listKeyGroups({ MaxItems: 1, Marker })).KeyGroupList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(x.KeyGroup.Id, x.KeyGroup.Id, x.KeyGroup.KeyGroupConfig.Name, x.KeyGroup.KeyGroupConfig.Comment),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-live', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    ids.push(await g.edge());
    await g.edge(false);
  }

  await compare(studio, s.liveFunctionChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listFunctions({ MaxItems: 1, Marker, Stage: 'LIVE' })).FunctionList!;
    return {
      items: (page.Items ?? [])
        .filter((x) => x.FunctionMetadata?.Stage === 'LIVE')
        .map((x: any) =>
          option(x.FunctionMetadata.FunctionARN, x.FunctionMetadata.FunctionARN, x.Name, x.FunctionConfig.Runtime),
        ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-encryption', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const ProfileId = await profile(g);
    const r = await cf.createFieldLevelEncryptionConfig({
      FieldLevelEncryptionConfig: {
        CallerReference: g.name(),
        Comment: Name,
        QueryArgProfileConfig: {
          ForwardWhenQueryArgProfileIsUnknown: false,
          QueryArgProfiles: rows({ QueryArg: 'q', ProfileId }),
        },
      },
    });
    const Id = r.FieldLevelEncryption!.Id!;
    g.own(() => cf.deleteFieldLevelEncryptionConfig({ Id, IfMatch: r.ETag }));
    ids.push(Id);
  }

  await compare(studio, s.encryptionChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listFieldLevelEncryptionConfigs({ MaxItems: 1, Marker })).FieldLevelEncryptionList!;
    return { items: (page.Items ?? []).map((x: any) => option(x.Id, x.Id, x.Comment)), next: page.NextMarker };
  });
});
test('studio.cloudfront-request-choices-logs', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createRealtimeLogConfig({
      Name,
      SamplingRate: 50,
      Fields: ['timestamp'],
      EndPoints: [
        {
          StreamType: 'Kinesis',
          KinesisStreamConfig: {
            RoleARN: 'arn:aws:iam::000000000000:role/' + Name,
            StreamARN: 'arn:aws:kinesis:us-east-1:000000000000:stream/' + Name,
          },
        },
      ],
    });
    g.own(() => cf.deleteRealtimeLogConfig({ Name }));
    ids.push(r.RealtimeLogConfig!.ARN!);
  }

  await compare(studio, s.realtimeLogChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listRealtimeLogConfigs({ MaxItems: 1, Marker })).RealtimeLogConfigs!;
    return {
      items: (page.Items ?? []).map((x: any) => option(x.ARN, x.ARN, x.Name, x.SamplingRate + '%')),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-deployment', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];
  const primary = await g.seed(await g.config(true));
  for (let i = 0; i < 2; i++) {
    ids.push(await staging(g, primary));
  }

  await compare(studio, s.deploymentChoices(e, 1), ids, async (Marker) => {
    const page = (await cf.listContinuousDeploymentPolicies({ MaxItems: 1, Marker })).ContinuousDeploymentPolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.ContinuousDeploymentPolicy.Id,
          x.ContinuousDeploymentPolicy.Id,
          ...x.ContinuousDeploymentPolicy.ContinuousDeploymentPolicyConfig.StagingDistributionDnsNames.Items,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-connections', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createConnectionFunction({
      Name,
      ConnectionFunctionConfig: { Runtime: 'cloudfront-js-2.0', Comment: Name },
      ConnectionFunctionCode: Buffer.from('function connectionHandler(event){return event;}'),
    });
    const Id = r.ConnectionFunctionSummary!.Id!;
    g.own(async () =>
      cf.deleteConnectionFunction({ Id, IfMatch: (await cf.describeConnectionFunction({ Identifier: Id })).ETag }),
    );
    ids.push(Id);
  }

  await compare(studio, s.connectionFunctionChoices(e, 1), ids, async (Marker) => {
    const page = await cf.listConnectionFunctions({ MaxItems: 1, Marker });
    return {
      items: (page.ConnectionFunctions ?? []).map((x: any) => option(x.Id, x.Id, x.Name, x.Stage)),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-trust', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const Bucket = await g.bucket(),
      Key = Name + '.pem';
    await g.s3.putObject({ Bucket, Key, Body: certificate(Name).Certificate });
    g.own(() => g.s3.deleteObject({ Bucket, Key }));
    const r = await cf.createTrustStore({
      Name,
      CaCertificatesBundleSource: { CaCertificatesBundleS3Location: { Bucket, Key, Region: 'us-east-1' } },
    });
    const Id = r.TrustStore!.Id!;
    g.own(async () => cf.deleteTrustStore({ Id, IfMatch: (await cf.getTrustStore({ Identifier: Id })).ETag }));
    ids.push(Id);
  }

  await compare(studio, s.trustStoreChoices(e, 1), ids, async (Marker) => {
    const page = await cf.listTrustStores({ MaxItems: 1, Marker });
    return {
      items: (page.TrustStoreList ?? []).map((x: any) => option(x.Id, x.Id, x.Name, x.Status)),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-cache-managed', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    ids.push((await g.cache()).Id);
  }
  const managed = (await cf.listCachePolicies({ Type: 'managed' })).CachePolicyList!.Items!;
  ids.splice(0, ids.length, ...managed.map((x) => x.CachePolicy!.Id!));
  await compare(studio, s.cachePolicyChoices(e, 1, 'managed'), ids, async (Marker) => {
    const page = (await cf.listCachePolicies({ MaxItems: 1, Marker, Type: 'managed' })).CachePolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.CachePolicy.Id,
          x.CachePolicy.Id,
          x.CachePolicy.CachePolicyConfig.Name,
          x.Type,
          x.CachePolicy.CachePolicyConfig.Comment,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-cache-custom', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    ids.push((await g.cache()).Id);
  }

  await compare(studio, s.cachePolicyChoices(e, 1, 'custom'), ids, async (Marker) => {
    const page = (await cf.listCachePolicies({ MaxItems: 1, Marker, Type: 'custom' })).CachePolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.CachePolicy.Id,
          x.CachePolicy.Id,
          x.CachePolicy.CachePolicyConfig.Name,
          x.Type,
          x.CachePolicy.CachePolicyConfig.Comment,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-origin-request-managed', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createOriginRequestPolicy({
      OriginRequestPolicyConfig: {
        Name,
        HeadersConfig: { HeaderBehavior: 'none' },
        CookiesConfig: { CookieBehavior: 'none' },
        QueryStringsConfig: { QueryStringBehavior: 'none' },
      },
    });
    const Id = r.OriginRequestPolicy!.Id!;
    g.own(() => cf.deleteOriginRequestPolicy({ Id, IfMatch: r.ETag }));
    ids.push(Id);
  }
  const managed = (await cf.listOriginRequestPolicies({ Type: 'managed' })).OriginRequestPolicyList!.Items!;
  ids.splice(0, ids.length, ...managed.map((x) => x.OriginRequestPolicy!.Id!));
  await compare(studio, s.originRequestPolicyChoices(e, 1, 'managed'), ids, async (Marker) => {
    const page = (await cf.listOriginRequestPolicies({ MaxItems: 1, Marker, Type: 'managed' }))
      .OriginRequestPolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.OriginRequestPolicy.Id,
          x.OriginRequestPolicy.Id,
          x.OriginRequestPolicy.OriginRequestPolicyConfig.Name,
          x.Type,
          x.OriginRequestPolicy.OriginRequestPolicyConfig.Comment,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-origin-request-custom', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createOriginRequestPolicy({
      OriginRequestPolicyConfig: {
        Name,
        HeadersConfig: { HeaderBehavior: 'none' },
        CookiesConfig: { CookieBehavior: 'none' },
        QueryStringsConfig: { QueryStringBehavior: 'none' },
      },
    });
    const Id = r.OriginRequestPolicy!.Id!;
    g.own(() => cf.deleteOriginRequestPolicy({ Id, IfMatch: r.ETag }));
    ids.push(Id);
  }

  await compare(studio, s.originRequestPolicyChoices(e, 1, 'custom'), ids, async (Marker) => {
    const page = (await cf.listOriginRequestPolicies({ MaxItems: 1, Marker, Type: 'custom' })).OriginRequestPolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.OriginRequestPolicy.Id,
          x.OriginRequestPolicy.Id,
          x.OriginRequestPolicy.OriginRequestPolicyConfig.Name,
          x.Type,
          x.OriginRequestPolicy.OriginRequestPolicyConfig.Comment,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-response-headers-managed', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createResponseHeadersPolicy({ ResponseHeadersPolicyConfig: { Name, Comment: g.name() } });
    const Id = r.ResponseHeadersPolicy!.Id!;
    g.own(() => cf.deleteResponseHeadersPolicy({ Id, IfMatch: r.ETag }));
    ids.push(Id);
  }
  const managed = (await cf.listResponseHeadersPolicies({ Type: 'managed' })).ResponseHeadersPolicyList!.Items!;
  ids.splice(0, ids.length, ...managed.map((x) => x.ResponseHeadersPolicy!.Id!));
  await compare(studio, s.responseHeadersPolicyChoices(e, 1, 'managed'), ids, async (Marker) => {
    const page = (await cf.listResponseHeadersPolicies({ MaxItems: 1, Marker, Type: 'managed' }))
      .ResponseHeadersPolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.ResponseHeadersPolicy.Id,
          x.ResponseHeadersPolicy.Id,
          x.ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Name,
          x.Type,
          x.ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Comment,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
test('studio.cloudfront-request-choices-response-headers-custom', async ({ ctx, studio }) => {
  const g = given(ctx),
    e = studio.endpoint,
    s = await sources(studio);
  const { cf } = g;
  const ids: string[] = [];

  for (let i = 0; i < 2; i++) {
    const Name = g.name();
    const r = await cf.createResponseHeadersPolicy({ ResponseHeadersPolicyConfig: { Name, Comment: g.name() } });
    const Id = r.ResponseHeadersPolicy!.Id!;
    g.own(() => cf.deleteResponseHeadersPolicy({ Id, IfMatch: r.ETag }));
    ids.push(Id);
  }

  await compare(studio, s.responseHeadersPolicyChoices(e, 1, 'custom'), ids, async (Marker) => {
    const page = (await cf.listResponseHeadersPolicies({ MaxItems: 1, Marker, Type: 'custom' }))
      .ResponseHeadersPolicyList!;
    return {
      items: (page.Items ?? []).map((x: any) =>
        option(
          x.ResponseHeadersPolicy.Id,
          x.ResponseHeadersPolicy.Id,
          x.ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Name,
          x.Type,
          x.ResponseHeadersPolicy.ResponseHeadersPolicyConfig.Comment,
        ),
      ),
      next: page.NextMarker,
    };
  });
});
