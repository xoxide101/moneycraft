<?php
/**
 * Template / backup for moneycraft.account.php.
 *
 * To reset or restore the account file: rename this file to
 * moneycraft.account.php (overwriting the old one), then edit it.
 *
 * Two ways to store the password:
 *
 *   1. Plain, simplest on a local machine:
 *        'password' => 'my-secret'
 *
 *   2. Hashed, better if the folder is ever on a shared host:
 *        php -r "echo password_hash('my-secret', PASSWORD_DEFAULT), PHP_EOL;"
 *      then paste the result:
 *        'password_hash' => '$2y$10$…'
 *      and leave 'password' as ''.
 *
 * While 'password' is '' or 'CHANGE-ME' and no hash is set, index.php refuses
 * to sign anyone in and shows these instructions on the sign-in page.
 */

return [
    'user' => 'admin',
    'password' => 'CHANGE-ME',
    'password_hash' => '',
    'title' => 'Moneycraft',
];
