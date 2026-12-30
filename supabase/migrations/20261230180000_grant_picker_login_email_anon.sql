-- Allow unauthenticated (anon) and authenticated users to resolve an approved
-- PC-XXXX Picker Login ID to its auth email during sign-in / password reset.
GRANT EXECUTE ON FUNCTION public.get_picker_login_email(text) TO anon, authenticated;
