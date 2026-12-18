<?php

declare(strict_types=1);

namespace App\Exception;

/** Étiquette inexistante, supprimée ou d'un autre compte : une seule erreur pour les trois cas (CA154). */
final class UnknownLabelException extends \RuntimeException
{
}
