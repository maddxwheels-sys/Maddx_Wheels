REVOKE ALL ON FUNCTION public.assign_first_admin() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_first_admin() TO service_role;
REVOKE ALL ON FUNCTION public.handle_new_user_profile() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.handle_new_user_profile() TO service_role;