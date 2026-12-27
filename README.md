# CampusPulse (Supabase version)

1. supabase.com par NAYA project banayein. SQL Editor mein `supabase.sql` paste karke Run karein.
   Phir `delete.sql` bhi paste karke Run karein (admin delete feature).
   Uske baad `upgrade.sql` Run karein (approval, apna post delete, profile change).
2. Project Settings > API se URL aur anon/publishable key `config.js` mein bharein.
3. Authentication settings mein "Confirm email" band karein (testing ke liye). Chalu rakhna ho to apna SMTP lagana padega,
   aur URL Configuration mein Site URL apni website ka rakhein.
4. Saari files GitHub repo ke root mein upload karein, phir Settings > Pages > Deploy from branch > main.
5. Website par register karein, phir SQL Editor mein apna admin banayein:

       update public.profiles set role = 'admin', approved = true where email = 'aapka@email.com';

6. Phone mein site kholein > browser menu > Add to Home Screen.
