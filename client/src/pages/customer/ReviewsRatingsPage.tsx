import { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { EventDoc, ReviewDoc } from '../../types';

export function ReviewsRatingsPage() {
  const [params] = useSearchParams();
  const { user } = useAuth();

  const [events, setEvents] = useState<EventDoc[]>([]);
  const [reviews, setReviews] = useState<ReviewDoc[]>([]);
  const [eventId, setEventId] = useState(params.get('eventId') || '');
  const [rating, setRating] = useState(5);
  const [title, setTitle] = useState('');
  const [comment, setComment] = useState('');
  const [submitted, setSubmitted] = useState('');

  const load = async () => {
    const [evRes, revRes] = await Promise.all([
      apiFetch<{ events: EventDoc[] }>('/events?limit=20'),
      apiFetch<{ reviews: ReviewDoc[] }>('/users/reviews'),
    ]);
    setEvents(evRes.events);
    if (!eventId && evRes.events[0]) setEventId(evRes.events[0]._id);
    setReviews(revRes.reviews);
  };

  useEffect(() => {
    load();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/users/reviews', {
      method: 'POST',
      body: JSON.stringify({ eventId, rating, title, comment, tags: ['Verified Attendee'] }),
    });
    setTitle('');
    setComment('');
    setSubmitted('Thank you! Your review is now published.');
    load();
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
      <div className="lg:col-span-5 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
        <h1 className="font-headline text-headline-md text-main-text">Rate &amp; Review an Event</h1>
        {!user ? (
          <p className="font-body text-body-md text-muted-text">
            Please <Link to="/login" className="text-electric-purple font-label underline">sign in</Link> to publish a review.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-sm">
            {submitted && <p className="font-label text-label-md text-success">{submitted}</p>}
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Select Event</span>
              <select
                value={eventId}
                onChange={(e) => setEventId(e.target.value)}
                className="h-[48px] px-sm rounded-md border border-border-line"
              >
                {events.map((ev) => (
                  <option key={ev._id} value={ev._id}>{ev.title}</option>
                ))}
              </select>
            </label>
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
                placeholder="Unforgettable live atmosphere!"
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
            <button
              type="submit"
              className="min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
            >
              Publish Review
            </button>
          </form>
        )}
      </div>

      <div className="lg:col-span-7 flex flex-col gap-md">
        <h2 className="font-headline text-headline-md text-main-text">
          Published Reviews &amp; Organizer Replies
        </h2>
        {reviews.map((rev) => (
          <article key={rev._id} className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-sm uppercase text-electric-purple">
                {rev.eventTitle}
              </span>
              <span className="font-label text-label-sm text-warning tabular-nums">
                {'★'.repeat(rev.rating)} ({rev.rating}/5)
              </span>
            </div>
            {rev.title && <h3 className="font-title text-title-md text-main-text">{rev.title}</h3>}
            <p className="font-body text-body-md text-main-text">{rev.comment}</p>
            <p className="font-label text-label-sm text-muted-text">By {rev.userName}</p>
            {rev.organizerReply && (
              <div className="mt-xs p-sm rounded-md bg-purple-light/50 border-l-2 border-electric-purple">
                <p className="font-label text-label-sm text-electric-purple">Organizer Reply</p>
                <p className="font-body text-label-md text-main-text">{rev.organizerReply}</p>
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
