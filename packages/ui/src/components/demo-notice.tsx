import {
    Alert,
    AlertDescription,
    AlertTitle,
} from "@propfirmcore/ui/components/alert";

/** Sign-in notice on the public demo, where `demo:reset` runs nightly. */
export function DemoNotice({
    login,
}: {
    login?: { email: string; password: string };
}) {
    return (
        // A static notice: "note", not the live "alert" role.
        <Alert data-testid="demo-notice" role="note">
            <AlertTitle>Demo: data resets daily at 03:00 UTC</AlertTitle>
            {login ? (
                <AlertDescription>
                    Sign in as <code>{login.email}</code> with password{" "}
                    <code>{login.password}</code>.
                </AlertDescription>
            ) : null}
        </Alert>
    );
}
