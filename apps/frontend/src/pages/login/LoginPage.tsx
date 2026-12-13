import {
  API_ERROR_CODES,
  INVALID_LOGIN_MESSAGE,
  loginRequestSchema,
  validate,
  type LoginRequest,
} from '@aitdemo/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation } from 'react-router';
import { errorMessage, isApiError } from '@/api/client';
import { useAuth } from '@/auth/auth-context';
import { redirectTarget } from '@/auth/guards';
import { DEMO_ACCOUNTS, roleLabel, type DemoAccount } from '@/auth/roles';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { InlineAlert } from '@/components/states';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { formResolver } from '@/lib/form-resolver';

const EMPTY_LOGIN: LoginRequest = { username: '', password: '' };

/** The shared login rules: the username is trimmed, both fields are required. */
const loginResolver = formResolver((values: LoginRequest) => validate(loginRequestSchema, values));

/** A failed login always shows the same message (no hint which half was wrong). */
function loginErrorMessage(error: unknown): string {
  if (isApiError(error) && error.code === API_ERROR_CODES.UNAUTHENTICATED) {
    return INVALID_LOGIN_MESSAGE;
  }
  return errorMessage(error);
}

function DemoAccounts({ onFill }: { onFill: (account: DemoAccount) => void }) {
  return (
    <section aria-labelledby="demo-accounts-title" className="flex flex-col gap-3 border-t pt-5">
      <div>
        <h2 id="demo-accounts-title" className="text-sm font-semibold">
          Demo accounts
        </h2>
        <p className="text-xs text-muted-foreground">
          For the demo only. Fill in an account, then sign in.
        </p>
      </div>
      <ul className="flex flex-col gap-2">
        {DEMO_ACCOUNTS.map((account) => (
          <li
            key={account.username}
            className="flex items-center justify-between gap-3 rounded-md border px-3 py-2"
          >
            <div className="min-w-0 text-sm">
              <p>
                <span className="font-mono font-medium">{account.username}</span>
                <span className="text-muted-foreground"> / </span>
                <span className="font-mono">{account.password}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                {roleLabel(account.role)} · {account.description}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Fill in ${account.username}`}
              onClick={() => {
                onFill(account);
              }}
            >
              Fill in
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Sign-in screen (SPEC 12): no sidebar, the logo on the ink band, username and password, one
 * message for any wrong login, and the demo-account quick-fill buttons. A signed-in user is sent
 * on: to the page they were trying to open, or the dashboard.
 */
export function LoginPage() {
  const { user, signIn } = useAuth();
  const location = useLocation();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<LoginRequest>({
    resolver: loginResolver,
    defaultValues: EMPTY_LOGIN,
    mode: 'onSubmit',
  });

  if (user !== null) {
    return <Navigate to={redirectTarget(location.state)} replace />;
  }

  async function onSubmit(values: LoginRequest) {
    setFormError(null);
    try {
      await signIn(values);
    } catch (error) {
      setFormError(loginErrorMessage(error));
      form.resetField('password');
      form.setFocus('password');
    }
  }

  function fill(account: DemoAccount) {
    setFormError(null);
    form.reset({ username: account.username, password: account.password });
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <header
        data-surface="inverse"
        data-testid="login-band"
        className="flex h-14 shrink-0 items-center justify-between border-b border-inverse-border bg-inverse px-4 text-inverse-foreground sm:px-6"
      >
        <img src="/logo.svg" alt="awardit" width={138} height={31} className="h-[31px] w-[138px]" />
        <ThemeToggle />
      </header>
      <main id="main" className="flex flex-1 items-start justify-center px-4 py-10 sm:py-16">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle>
              <h1 className="text-xl">Sign in</h1>
            </CardTitle>
            <CardDescription>Rewards points: transactions, members and campaigns.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            <Form {...form}>
              <form
                noValidate
                aria-label="Sign in"
                onSubmit={(event) => {
                  void form.handleSubmit(onSubmit)(event);
                }}
                className="flex flex-col gap-4"
              >
                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Username</FormLabel>
                      <FormControl>
                        <Input autoComplete="username" autoCapitalize="none" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Password</FormLabel>
                      <FormControl>
                        <Input type="password" autoComplete="current-password" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {formError === null ? null : <InlineAlert>{formError}</InlineAlert>}
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  {form.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
                </Button>
              </form>
            </Form>
            <DemoAccounts onFill={fill} />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
