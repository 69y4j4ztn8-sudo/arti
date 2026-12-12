# Arti

Личный трекер заданий с аккаунтами Supabase, уровнями, серией молний, календарём и достижениями.

## Подключение Supabase

1. Создайте проект Supabase и скопируйте Project URL и publishable key в `supabase-config.js`. Никогда не помещайте `service_role` key в файлы сайта.
2. Откройте **SQL Editor**, вставьте `supabase/schema.sql` и нажмите **Run**.
3. В **Authentication → Sign In / Providers → Email** выключите **Confirm email**. Arti использует логин-имя вместо адреса почты, поэтому коды подтверждения отправлять некуда.
4. Откройте сайт и зарегистрируйтесь: имя — логин, PIN должен быть не короче 8 символов. PIN хранится и проверяется Supabase Auth; Arti не сохраняет его в профиль.
5. Чтобы дать своему аккаунту права администратора, найдите его UUID в **Authentication → Users** и выполните в SQL Editor:

   ```sql
   insert into public.admin_users (user_id)
   values ('UUID-ВАШЕГО-АККАУНТА')
   on conflict (user_id) do nothing;
   ```

   После этого выйдите и войдите в аккаунт снова. Админ-панель и просмотр других профилей защищаются серверными RLS-правилами и ролью в `admin_users`, а не паролем, зашитым в JavaScript.

> Вход по имени реализован через непубличный синтетический email внутри Supabase Auth. Используйте длинный уникальный PIN/пароль: входа по email и самостоятельного восстановления PIN у этой схемы нет.

## Разработка

```bash
python3 -m http.server 4173
```

Откройте `http://localhost:4173`. Supabase Auth должен быть настроен с отключённым подтверждением email.
