/** Run a test with a different default locale for collation. Explicit locales keep their native behavior. */
export async function withDefaultLocale(locale: string, run: () => void | Promise<void>): Promise<void> {
  const Collator = Intl.Collator;
  const localeCompare = String.prototype.localeCompare;
  const localeFor = (requested: Intl.LocalesArgument) =>
    requested === undefined || requested === 'und' ? locale : requested;

  Intl.Collator = new Proxy(Collator, {
    apply(target, _receiver, [requested, options]: Parameters<typeof Collator>) {
      return target(localeFor(requested), options);
    },
    construct(target, [requested, options]: ConstructorParameters<typeof Collator>) {
      return new target(localeFor(requested), options);
    },
  });
  String.prototype.localeCompare = function (
    this: string,
    other: string,
    requested?: Intl.LocalesArgument,
    options?: Intl.CollatorOptions,
  ) {
    return localeCompare.call(this, other, localeFor(requested), options);
  };

  try {
    await run();
  } finally {
    Intl.Collator = Collator;
    String.prototype.localeCompare = localeCompare;
  }
}
