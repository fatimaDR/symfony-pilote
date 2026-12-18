<?php

declare(strict_types=1);

namespace App\Exception;

/** Le compte a été supprimé pendant la requête : l'appelant est traité comme non connecté. */
final class AccountNoLongerExistsException extends \RuntimeException
{
}
