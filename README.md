# Path Drawer

Draw and time autonomous routes for VEX V5RC Override on a top-down field. Match (15 s) and Skills (60 s) modes, piece pickup and scoring, goal and loader alignment, retrace, video export, and optional accounts with cloud-saved paths.

Static site: open `index.html` through any web server. `python serve.py 8765` serves it locally with caching off.

Cloud saves use Supabase. Run `cloud.sql` once in the Supabase SQL editor, and turn off "Confirm email" under Authentication so username sign-up works.
