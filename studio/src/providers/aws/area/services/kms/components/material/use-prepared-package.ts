import { useState } from 'react';

import type { PackageFiles } from './material-change';

export type PackageFile = keyof PackageFiles;

export const PACKAGE_FILES = [
  { name: 'importToken', label: 'Import token' },
  { name: 'wrappedMaterial', label: 'Wrapped key material' },
] as const satisfies readonly { name: PackageFile; label: string }[];

/**
 * The two files of one submission, held by the open dialog alone. They leave with it, and `clear` empties the fields
 * as a submission takes them, so another attempt needs both files chosen again.
 */
export function usePreparedPackage() {
  const [files, setFiles] = useState<{ [K in PackageFile]?: File | undefined }>({});
  const [errors, setErrors] = useState<{ [K in PackageFile]?: string | undefined }>({});
  return {
    files,
    errors,
    choose: (name: PackageFile, file: File | undefined) => {
      setFiles((current) => ({ ...current, [name]: file }));
      setErrors((current) => ({ ...current, [name]: undefined }));
    },
    /** Both files, or `undefined` with what is missing said at its field. */
    check: (): PackageFiles | undefined => {
      const { importToken, wrappedMaterial } = files;
      const wrong = PACKAGE_FILES.flatMap(({ name, label }) => {
        const file = files[name];
        if (file === undefined) return [[name, `Choose the ${label.toLowerCase()} file.`]];
        return file.size === 0 ? [[name, 'This file is empty. Choose another.']] : [];
      });
      setErrors(Object.fromEntries(wrong) as Partial<Record<PackageFile, string>>);
      if (wrong.length > 0 || importToken === undefined || wrappedMaterial === undefined) return undefined;
      return { importToken, wrappedMaterial };
    },
    clear: () => {
      setFiles({});
      setErrors({});
    },
  };
}

export type PreparedFiles = ReturnType<typeof usePreparedPackage>;
