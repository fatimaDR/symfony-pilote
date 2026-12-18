<?php

declare(strict_types=1);

namespace App\Service;

use App\Entity\Label;
use App\Entity\User;
use App\Exception\AccountNoLongerExistsException;
use App\Exception\LabelAlreadyExistsException;
use App\Exception\LabelLimitReachedException;
use App\Repository\LabelRepository;
use App\Repository\UserRepository;
use Doctrine\DBAL\Exception\UniqueConstraintViolationException;
use Doctrine\ORM\EntityManagerInterface;
use Doctrine\Persistence\ManagerRegistry;

/** Écritures d'étiquettes. Le nom reçu est déjà normalisé par `LabelNameNormalizer::display`. */
final readonly class LabelManager
{
    public function __construct(
        private EntityManagerInterface $em,
        private ManagerRegistry $registry,
        private LabelRepository $labels,
        private UserRepository $users,
        private LabelNameNormalizer $normalizer,
    ) {
    }

    /**
     * Le verrou du compte est la première instruction de la transaction : les créations d'un même
     * compte passent l'une après l'autre, le comptage est donc fiable. Le doublon n'est pas
     * vérifié avant : l'index unique tranche. « Maximum » l'emporte sur « existe déjà ».
     *
     * @throws AccountNoLongerExistsException
     * @throws LabelLimitReachedException
     * @throws LabelAlreadyExistsException
     */
    public function create(User $owner, string $name): Label
    {
        $label = new Label($owner, $name, $this->normalizer->key($name));

        try {
            $created = $this->em->wrapInTransaction(function () use ($owner, $label): bool {
                if (!$this->users->lockForUpdate((int) $owner->getId())) {
                    throw new AccountNoLongerExistsException();
                }

                if ($this->labels->countByOwner($owner) >= Label::MAX_PER_OWNER) {
                    return false;
                }

                $this->em->persist($label);
                $this->em->flush();

                return true;
            });
        } catch (UniqueConstraintViolationException) {
            // L'EntityManager est fermé après l'exception : on le remplace.
            $this->registry->resetManager();

            throw new LabelAlreadyExistsException();
        }

        if (!$created) {
            throw new LabelLimitReachedException();
        }

        return $label;
    }

    /**
     * Pas de verrou : seul l'index unique tranche. Même clé (casse seule) : pas de conflit.
     *
     * @throws LabelAlreadyExistsException
     */
    public function rename(int $id, User $owner, string $name): ?Label
    {
        $label = $this->labels->findOneBy(['id' => $id, 'owner' => $owner]);
        if (null === $label) {
            return null;
        }

        $label->rename($name, $this->normalizer->key($name));

        try {
            $this->em->flush();
        } catch (UniqueConstraintViolationException) {
            $this->registry->resetManager();

            throw new LabelAlreadyExistsException();
        }

        return $label;
    }

    /** Un seul DELETE avec le propriétaire : 0 ligne pour autrui comme pour inexistant. */
    public function delete(int $id, User $owner): bool
    {
        return $this->labels->deleteByIdAndOwner($id, $owner) > 0;
    }
}
