<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Validator;

class CreateOwnerCommand extends Command
{
    protected $signature = 'local:create-owner
        {--name= : Nama owner (default: Owner)}
        {--email= : Email owner}
        {--password= : Password owner (minimal 8 karakter)}
        {--if-missing : Lewati bila akun owner sudah ada}';

    protected $description = 'Create the first owner account or reset an existing account to owner';

    public function handle(): int
    {
        $name = trim((string) $this->option('name'));
        $email = strtolower(trim((string) $this->option('email')));
        $password = (string) $this->option('password');

        $validator = Validator::make([
            'name' => $name === '' ? 'Owner' : $name,
            'email' => $email,
            'password' => $password,
        ], [
            'name' => ['required', 'string', 'max:100'],
            'email' => ['required', 'string', 'email', 'max:150'],
            'password' => ['required', 'string', 'min:8', 'max:100'],
        ]);

        if ($validator->fails()) {
            foreach ($validator->errors()->all() as $message) {
                $this->error($message);
            }

            return self::FAILURE;
        }

        if ($this->option('if-missing') && User::query()->where('role', User::ROLE_OWNER)->exists()) {
            $this->info('Owner sudah ada; pembuatan owner dilewati.');

            return self::SUCCESS;
        }

        $user = User::query()->where('email', $email)->first();

        if ($user !== null) {
            $user->fill([
                'name' => $name === '' ? $user->name : $name,
                'password' => $password,
                'role' => User::ROLE_OWNER,
                'is_active' => true,
            ])->save();

            $this->info("Akun owner diperbarui: {$email}");

            return self::SUCCESS;
        }

        User::create([
            'name' => $name === '' ? 'Owner' : $name,
            'email' => $email,
            'password' => $password,
            'role' => User::ROLE_OWNER,
            'is_active' => true,
        ]);

        $this->info("Akun owner dibuat: {$email}");

        return self::SUCCESS;
    }
}
