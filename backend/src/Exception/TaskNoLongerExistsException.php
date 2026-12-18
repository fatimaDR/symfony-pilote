<?php

declare(strict_types=1);

namespace App\Exception;

/** La tâche a été supprimée pendant la requête : même réponse qu'une tâche inexistante (404). */
final class TaskNoLongerExistsException extends \RuntimeException
{
}
