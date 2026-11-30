import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { serviceService, jobService } from '../services/api';
import type { Service } from '../types/api';

const PostJobForm = () => {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    serviceId: '',
    budget: '',
    location: '',
    description: '',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    const fetchServices = async () => {
      try {
        const response = await serviceService.getServices();
        setServices(response.data);
        setLoading(false);
      } catch (err) {
        setError('Failed to load services');
        setLoading(false);
      }
    };

    fetchServices();
  }, []);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    setError(null);

    try {
      // Validate form data
      if (!formData.serviceId || !formData.budget || !formData.location || !formData.description) {
        throw new Error('All fields are required');
      }

      // Validate budget is a number
      const budgetValue = parseFloat(formData.budget);
      if (isNaN(budgetValue)) {
        throw new Error('Budget must be a valid number');
      }

      // Create job payload
      const jobPayload = {
        title: `Job for ${services.find(s => s.id === formData.serviceId)?.name || 'Service'}`,
        description: formData.description,
        serviceId: formData.serviceId,
        budget: parseFloat(formData.budget),
        location: formData.location,
        status: 'open' as const
      };

      await jobService.createJob(jobPayload);

      // Redirect to jobs list on success
      navigate('/jobs');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred while creating the job');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return <div className="post-job-form">Loading services...</div>;
  }

  if (error) {
    return (
      <div className="post-job-form">
        <p className="error-message">{error}</p>
      </div>
    );
  }

  return (
    <div className="post-job-form">
      <h2>Post a New Job</h2>
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="serviceId">Service *</label>
          <select
            id="serviceId"
            name="serviceId"
            value={formData.serviceId}
            onChange={handleChange}
            required
          >
            <option value="">Select a service</option>
            {services.map(service => (
              <option key={service.id} value={service.id}>
                {service.name}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="budget">Budget (USD) *</label>
          <input
            type="number"
            id="budget"
            name="budget"
            value={formData.budget}
            onChange={handleChange}
            required
            min="0"
            step="0.01"
          />
        </div>

        <div className="form-group">
          <label htmlFor="location">Location *</label>
          <input
            type="text"
            id="location"
            name="location"
            value={formData.location}
            onChange={handleChange}
            required
          />
        </div>

        <div className="form-group">
          <label htmlFor="description">Description *</label>
          <textarea
            id="description"
            name="description"
            value={formData.description}
            onChange={handleChange}
            required
            rows={5}
            placeholder="Describe your job in detail..."
          />
        </div>

        {error && (
          <div className="error-message">
            {error}
          </div>
        )}

        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Creating Job...' : 'Post Job'}
        </button>
      </form>
    </div>
  );
};

export default PostJobForm;