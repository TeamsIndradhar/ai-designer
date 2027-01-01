'use client';

import { PASSWORD_MIN_LENGTH } from '@ai-designer/contracts';
import { CopyIcon, RefreshCwIcon } from 'lucide-react';
import { toast } from 'sonner';

import { FormField } from '@/components/forms/form-field';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { choice } from '@/lib/ui-choice';
import { cn } from '@/lib/utils';

/** Letters and digits nobody confuses when reading them out. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A random password in groups of four: about 93 bits. */
export function generatePassword(): string {
  const limit = 256 - (256 % ALPHABET.length);
  const out: string[] = [];
  while (out.length < 16)
    for (const b of crypto.getRandomValues(new Uint8Array(32)))
      // Bytes past the last whole round are skipped, so every letter is equally likely.
      if (b < limit && out.length < 16) out.push(ALPHABET[b % ALPHABET.length]!);
  return out.join('').replace(/(.{4})(?=.)/g, '$1-');
}

export type PasswordWay = 'email' | 'set';

/** By a link in an email, or set here and passed on. `password` counts only for the second. */
export function PasswordFields({
  way,
  onWay,
  password,
  onPassword,
}: {
  way: PasswordWay;
  onWay: (w: PasswordWay) => void;
  password: string;
  onPassword: (p: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-1" role="group" aria-label="Password">
        {(
          [
            ['email', 'Email a link'],
            ['set', 'Set a password now'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={way === v}
            className={cn('h-8 flex-1 rounded-md px-2 text-[13px]', choice(way === v))}
            onClick={() => {
              onWay(v);
              if (v === 'set' && !password) onPassword(generatePassword());
            }}
            data-testid={`password-way-${v}`}
          >
            {label}
          </button>
        ))}
      </div>
      {way === 'email' ? (
        <p className="text-[12px] text-muted-foreground">
          They choose their own password with the link. It is valid for 1 hour.
        </p>
      ) : (
        <div className="flex items-start gap-1">
          <FormField
            label="Password"
            className="flex-1"
            error={
              password.length < PASSWORD_MIN_LENGTH
                ? `Use at least ${PASSWORD_MIN_LENGTH} characters`
                : undefined
            }
            hint="Copy it now: it is not shown again. Ask them to change it in Settings after signing in."
          >
            <Input
              value={password}
              maxLength={128}
              autoComplete="off"
              className="font-mono"
              onChange={(e) => onPassword(e.target.value)}
              data-testid="password-value"
            />
          </FormField>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="mt-5"
            aria-label="Make another password"
            onClick={() => onPassword(generatePassword())}
          >
            <RefreshCwIcon />
          </Button>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="mt-5"
            aria-label="Copy the password"
            onClick={() =>
              void navigator.clipboard.writeText(password).then(
                () => toast.success('Password copied'),
                () => toast.error('Could not copy. Select it and copy it by hand.'),
              )
            }
          >
            <CopyIcon />
          </Button>
        </div>
      )}
    </div>
  );
}

export const passwordReady = (way: PasswordWay, password: string) =>
  way === 'email' || password.length >= PASSWORD_MIN_LENGTH;
