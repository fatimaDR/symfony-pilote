<?php

declare(strict_types=1);

namespace App\Enum;

enum TaskStatus: string
{
    case ToDo = 'a_faire';
    case InProgress = 'en_cours';
    case Done = 'terminee';
}
