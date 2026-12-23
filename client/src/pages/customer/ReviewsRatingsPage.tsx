import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { ReviewDoc } from '../../types';
import { CardSkeleton, ErrorRetry } from '../../components/ui/StateViews';

interface EligibleEvent {
  eventId: string;
  title: string;
  bookingCode: string;
  sessionDate: string;
}

export function ReviewsRatingsPage() {
  const [params] = useSearchParams();
  const { user } = useAuth();

  const [publicReviews, setPublicReviews] = useState<ReviewDoc[]>([]);
  const [myReviews, setMyReviews] = useState<ReviewDoc[]>([]);
  const [eligibleEvents, setEligibleEvents] = useState<EligibleEvent[]>([]);
  const [eventId, setEventId] = useState(params.get('eventId') || '');
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [revRes, myRes] = await Promise.all([
        apiFetch<{ reviews: ReviewDoc[] }>('/users/reviews'),
        user
          ? apiFetch<{ reviews: ReviewDoc[]; eligibleEvents: EligibleEvent[] }>('/users/reviews/my').catch(
              () => ({ reviews: [] as ReviewDoc[], eligibleEvents: [] as EligibleEvent[] })
            )
          : Promise.resolve({ reviews: [] as ReviewDoc[], eligibleEvents: [] as EligibleEvent[] }),
      ]);
      setPublicReviews(revRes.reviews);
      setMyReviews(myRes.reviews);
      setEligibleEvents(myRes.eligibleEvents);
      if (!eventId && myRes.eligibleEvents[0]) {
        setEventId(myRes.eligibleEvents[0].eventId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load reviews');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted('');
    setErrorMsg('');
    try {
      if (editingId) {
        await apiFetch(`/users/reviews/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify({ rating, title, comment }),
        });
        setSubmitted('Your review has been updated.');
      } else {
        await apiFetch('/users/reviews', {
          method: 'POST',
          body: JSON.stringify({ eventId, rating, title, comment, tags: ['Verified Attendee'] }),
        });
        setSubmitted('Thank you! Your verified review is now published.');
      }
      setEditingId(null);
      setTitle('');
      setComment('');
      await load();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit review');
    }
  };

  const startEdit = (rev: ReviewDoc) => {
    setEditingId(rev._id);
    setEventId(rev.eventId);
    setRating(rev.rating);
    setTitle(rev.title || '');
    setComment(rev.comment);
    setSubmitted('');
    setErrorMsg('');
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
      <div className="lg:col-span-5 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
        <div>
          <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm uppercase">
            Verified Bookings Only
          </span>
          <h1 className="font-headline text-headline-md text-main-text mt-xs">
            {editingId ? 'Edit Your Review' : 'Rate & Review a Booked Event'}
          </h1>
          <p className="font-body text-label-md text-muted-text">
            Reviews can only be submitted by attendees with a confirmed booking and edited within 30 days.
          </p>
        </div>

        {submitted && (
          <p role="status" className="p-sm rounded-md bg-success/15 text-main-text font-label text-label-md">
            {submitted}
          </p>
        )}
        {errorMsg && (
          <p role="alert" className="p-sm rounded-md bg-error/15 text-error font-label text-label-md">
            {errorMsg}
          </p>
        )}

        {!user ? (
          <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
            <p className="font-body text-body-md text-muted-text">
              Sign in to review events from your confirmed bookings.
            </p>
            <Link
              to="/login?returnTo=/reviews"
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md inline-flex items-center justify-center w-fit"
            >
              Sign In
            </Link>
          </div>
        ) : eligibleEvents.length === 0 && !editingId ? (
          <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-sm">
            <p className="font-body text-body-md text-muted-text">
              No confirmed bookings found on this account yet. Book and attend an event to publish a verified review.
            </p>
            <Link
              to="/explore"
              className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center justify-center w-fit"
            >
              Explore Events
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-sm">
            {!editingId && (
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-md">Select Your Booked Event</span>
                <select
                  value={eventId}
                  onChange={(e) => setEventId(e.target.value)}
                  className="h-[48px] px-sm rounded-md border border-border-line"
                >
                  {eligibleEvents.map((ev) => (
                    <option key={ev.eventId} value={ev.eventId}>
                      {ev.title} ({ev.bookingCode})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Star Rating</span>
              <div className="flex gap-xs">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className={`w-11 h-11 rounded-md border font-headline text-title-md ${
                      star <= rating
                        ? 'bg-warning/20 border-warning text-main-text'
                        : 'bg-page-bg border-border-line text-muted-text'
                    }`}
                  >
                    ★
                  </button>
                ))}
              </div>
            </div>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Review Title</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Summarize your experience"
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Your Experience *</span>
              <textarea
                required
                rows={4}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Share sound quality, gate entry speed, and seating comfort..."
                className="p-sm rounded-md border border-border-line"
              />
            </label>
            <div className="flex gap-xs">
              <button
                type="submit"
                className="flex-1 min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
              >
                {editingId ? 'Save Changes' : 'Publish Verified Review'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setTitle('');
                    setComment('');
                  }}
                  className="min-h-[48px] px-md rounded-md bg-page-bg border border-border-line font-label text-label-md"
                >
                  Cancel
                </button>
              )}
            </div>
          </form>
        )}

        {user && myReviews.length > 0 && (
          <div className="border-t border-border-line pt-md flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">Your Published Reviews</h2>
            {myReviews.map((r) => (
              <div key={r._id} className="p-sm rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
                <div className="flex items-center justify-between gap-xs">
                  <span className="font-label text-label-sm text-electric-purple">{r.eventTitle}</span>
                  <button
                    type="button"
                    onClick={() => startEdit(r)}
                    className="font-label text-label-sm text-electric-purple hover:underline"
                  >
                    Edit
                  </button>
                </div>
                <p className="font-body text-label-md text-main-text">{r.comment}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="lg:col-span-7 flex flex-col gap-md">
        <h2 className="font-headline text-headline-md text-main-text">
          Verified Attendee Reviews ({publicReviews.length})
        </h2>
        {loading ? (
          <CardSkeleton count={2} />
        ) : errorMsg && publicReviews.length === 0 ? (
          <ErrorRetry message={errorMsg} onRetry={load} />
        ) : publicReviews.length === 0 ? (
          <p className="font-body text-body-md text-muted-text">No published reviews yet.</p>
        ) : (
          publicReviews.map((rev) => (
            <article
              key={rev._id}
              className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-xs">
                <span className="font-label text-label-sm uppercase text-electric-purple">
                  {rev.eventTitle}
                </span>
                <span className="font-label text-label-sm text-warning tabular-nums">
                  {'★'.repeat(rev.rating)} ({rev.rating}/5)
                </span>
              </div>
              {rev.title && <h3 className="font-title text-title-md text-main-text">{rev.title}</h3>}
              <p className="font-body text-body-md text-main-text">{rev.comment}</p>
              <p className="font-label text-label-sm text-muted-text">
                Verified attendee • {rev.userName}
              </p>
              {rev.organizerReply && (
                <div className="mt-xs p-sm rounded-md bg-purple-light/50 border-l-2 border-electric-purple">
                  <p className="font-label text-label-sm text-electric-purple">Organizer Reply</p>
                  <p className="font-body text-label-md text-main-text">{rev.organizerReply}</p>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </div>
  );
}
